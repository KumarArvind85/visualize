#!/usr/bin/env node

/**
 * Loopviz Launcher Reference Implementation
 *
 * Design-only reference for the proposed launcher interface:
 * loopviz run --profile <id> [--registry <url>] [--dry-run] -- <executable> [args...]
 *
 * This demonstrates the validation and configuration steps.
 * Full implementation requires:
 * - Registry server with profile versioning and auth
 * - Credential store integration
 * - Adapter implementations for each SDK
 * - Child process spawning and signal handling
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import Ajv from 'ajv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/**
 * Local profile registry (reference implementation)
 * In production, this would be a remote server with authentication
 */
class LocalProfileRegistry {
  constructor(profilesDir = './profiles') {
    this.profilesDir = profilesDir;
    this.schema = this.loadSchema();
  }

  loadSchema() {
    const schemaPath = path.join(__dirname, 'profile.schema.json');
    return JSON.parse(fs.readFileSync(schemaPath, 'utf-8'));
  }

  /**
   * Retrieve a profile by ID with validation
   */
  getProfile(profileId) {
    // In local dev, profiles can be loaded from files
    const profilePath = path.join(this.profilesDir, `${profileId}.json`);

    if (!fs.existsSync(profilePath)) {
      throw new Error(`Profile not found: ${profileId}`);
    }

    const profile = JSON.parse(fs.readFileSync(profilePath, 'utf-8'));
    this.validateProfile(profile);
    return profile;
  }

  /**
   * Validate profile against schema
   */
  validateProfile(profile) {
    const ajv = new Ajv();
    const validate = ajv.compile(this.schema);

    if (!validate(profile)) {
      throw new Error(
        `Profile validation failed: ${JSON.stringify(validate.errors)}`
      );
    }
  }
}

/**
 * Capability catalog reference
 * In production, this would be versioned and fetched from registry
 */
class CapabilityCatalog {
  constructor() {
    this.adapters = {
      'native-otlp': {
        versions: ['1.0.0', '1.1.0'],
        sdks: {
          'opentelemetry-python': {
            minVersion: '1.18.0',
            supportedVersions: ['1.18.0', '1.19.0', '1.20.0'],
            capabilities: [
              'tracing',
              'attributes-capture',
              'sampling-parentbased',
            ],
          },
          'opentelemetry-node': {
            minVersion: '0.40.0',
            supportedVersions: ['0.40.0', '0.45.0'],
            capabilities: [
              'tracing',
              'attributes-capture',
              'events-capture',
              'sampling-traceidratio',
            ],
          },
          'custom': {
            capabilities: ['tracing'],
          },
        },
      },
      'custom': {
        versions: ['1.0.0'],
        sdks: {
          'custom': {
            capabilities: [],
          },
        },
      },
    };
  }

  /**
   * Check adapter and SDK compatibility
   */
  checkCompatibility(adapter, sdk, capture, sampling) {
    const adapterInfo = this.adapters[adapter];
    if (!adapterInfo) {
      throw new Error(`Unknown adapter: ${adapter}`);
    }

    const sdkInfo = adapterInfo.sdks[sdk];
    if (!sdkInfo) {
      throw new Error(
        `SDK ${sdk} not supported by adapter ${adapter}`
      );
    }

    // Check capability support
    const capabilities = new Set(sdkInfo.capabilities || []);
    const gaps = [];

    if (capture.attributes && !capabilities.has('attributes-capture')) {
      gaps.push('attribute capture not supported');
    }
    if (capture.events && !capabilities.has('events-capture')) {
      gaps.push('event capture not supported');
    }

    return { supported: gaps.length === 0, gaps };
  }
}

/**
 * Credential resolver (reference)
 * In production, integrate with OS keychain, vault, sealed secrets, etc.
 */
class CredentialResolver {
  /**
   * Resolve credential reference to actual credential
   * Format: "env:VAR_NAME" or "vault:secret-path"
   */
  static resolve(credentialRef) {
    if (!credentialRef) {
      return null;
    }

    if (credentialRef.startsWith('env:')) {
      const envVar = credentialRef.slice(4);
      const value = process.env[envVar];
      if (!value) {
        throw new Error(
          `Credential environment variable not set: ${envVar}`
        );
      }
      return value;
    }

    if (credentialRef.startsWith('vault:')) {
      throw new Error('Vault integration not implemented in starter');
    }

    throw new Error(`Unknown credential reference scheme: ${credentialRef}`);
  }
}

/**
 * Endpoint validator
 */
class EndpointValidator {
  static validate(endpoint, local = false) {
    try {
      const url = new URL(endpoint);

      // For local dev only: allow http://localhost
      if (!local && url.protocol === 'http:') {
        if (url.hostname !== 'localhost' && url.hostname !== '127.0.0.1') {
          throw new Error('HTTP allowed only for localhost in local dev mode');
        }
      }

      // Warn about credentials in URL
      if (url.username || url.password) {
        console.warn(
          'WARNING: Credentials embedded in endpoint URL. Use credentialRef instead.'
        );
      }

      return true;
    } catch (error) {
      throw new Error(`Invalid endpoint URL: ${endpoint}`);
    }
  }
}

/**
 * Adapter translator (reference)
 * Maps profile to SDK-specific environment variables
 */
class AdapterTranslator {
  /**
   * Translate profile to environment variables
   */
  static translateToEnv(profile) {
    const env = process.env;
    const vars = {
      OTEL_SERVICE_NAME: profile.export.serviceName,
      OTEL_EXPORTER_OTLP_ENDPOINT: profile.export.endpoint,
    };

    // Map protocol to SDK-specific variable
    if (profile.export.protocol === 'http/protobuf') {
      vars.OTEL_EXPORTER_OTLP_PROTOCOL = 'http/protobuf';
    } else if (profile.export.protocol === 'grpc') {
      vars.OTEL_EXPORTER_OTLP_PROTOCOL = 'grpc';
    }

    // Set sampling
    if (profile.sampling) {
      vars.OTEL_TRACES_SAMPLER = 'parentbased_traceidratio';
      vars.OTEL_TRACES_SAMPLER_ARG = profile.sampling.probability.toString();
    }

    return vars;
  }

  /**
   * Verify SDK-specific configuration was actually applied
   * (This would need to be validated at runtime by the instrumentation)
   */
  static verifyApplied(profile) {
    console.log(
      'Note: Environment variables alone cannot guarantee instrumentation.'
    );
    console.log('Verify with: OTEL_SDK_DISABLED=false otel_sdk_initialized() check'
    );
  }
}

/**
 * Dry-run planner
 */
class DryRunPlanner {
  static plan(profile, executable, args) {
    const env = AdapterTranslator.translateToEnv(profile);
    const catalog = new CapabilityCatalog();
    const { supported, gaps } = catalog.checkCompatibility(
      profile.source.adapter,
      profile.source.sdk,
      profile.capture,
      profile.sampling
    );

    console.log('Dry-run plan:');
    console.log(`  Profile: ${profile.id} (v${profile.version})`);
    console.log(`  Adapter: ${profile.source.adapter}`);
    console.log(`  SDK: ${profile.source.sdk}`);
    console.log(`  Endpoint: ${profile.export.endpoint}`);
    console.log(`  Service Name: ${profile.export.serviceName}`);
    console.log(
      `  Sampling: ${profile.sampling.sampler} @ ${
        profile.sampling.probability
      }`
    );
    console.log(`  Capture: ${profile.capture.content}`);

    console.log('\nEnvironment variables:');
    Object.entries(env).forEach(([key, value]) => {
      console.log(`  ${key}=${value}`);
    });

    if (!supported) {
      console.log('\n⚠ Capability gaps:');
      gaps.forEach((gap) => console.log(`  - ${gap}`));
    }

    console.log(`\nExecutable: ${executable} ${args.join(' ')}`);
    console.log('(Not started due to --dry-run)');
  }
}

/**
 * Main launcher implementation
 */
async function main() {
  const args = process.argv.slice(2);

  // Parse arguments
  let profileId;
  let registryUrl;
  let dryRun = false;
  let executableIndex = -1;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--profile' && i + 1 < args.length) {
      profileId = args[i + 1];
      i++;
    } else if (args[i] === '--registry' && i + 1 < args.length) {
      registryUrl = args[i + 1];
      i++;
    } else if (args[i] === '--dry-run') {
      dryRun = true;
    } else if (args[i] === '--') {
      executableIndex = i + 1;
      break;
    }
  }

  if (!profileId || executableIndex === -1) {
    console.error(
      'Usage: node launcher.mjs --profile <id> [--registry <url>] [--dry-run] -- <executable> [args...]'
    );
    process.exit(1);
  }

  try {
    // Step 1: Retrieve and validate profile
    console.log(`Loading profile: ${profileId}`);
    const registry = new LocalProfileRegistry();
    const profile = registry.getProfile(profileId);

    // Step 2: Check adapter and SDK compatibility
    console.log(`Validating adapter compatibility...`);
    const catalog = new CapabilityCatalog();
    const { supported, gaps } = catalog.checkCompatibility(
      profile.source.adapter,
      profile.source.sdk,
      profile.capture,
      profile.sampling
    );

    if (!supported) {
      console.warn(`⚠ Capability gaps detected:`);
      gaps.forEach((gap) => console.warn(`  - ${gap}`));
      console.warn('Proceeding anyway (feature may not be enforced)...\n');
    }

    // Step 3: Resolve credentials
    if (profile.export.credentialRef) {
      console.log('Resolving credentials...');
      const credential = CredentialResolver.resolve(
        profile.export.credentialRef
      );
      // Credentials would be used here (not logged)
    }

    // Step 4: Validate endpoint
    console.log('Validating endpoint...');
    EndpointValidator.validate(profile.export.endpoint, true); // true = local dev mode

    // Step 5: Prepare environment
    console.log('Preparing environment variables...');
    const envVars = AdapterTranslator.translateToEnv(profile);

    // Step 6: Dry-run or execute
    if (dryRun) {
      const executable = args[executableIndex];
      const execArgs = args.slice(executableIndex + 1);
      DryRunPlanner.plan(profile, executable, execArgs);
    } else {
      console.log('✓ Profile validation passed');
      console.log('✓ Capability checks completed');
      console.log('✓ Endpoint validated');
      console.log(
        '\nNote: Child process spawning not implemented in reference.'
      );
      console.log('In production, spawn child with:');
      console.log(
        `  - Inherited stdio (stdin, stdout, stderr)`
      );
      console.log('  - Signal propagation (SIGTERM, SIGINT)');
      console.log('  - Exit status pass-through');
      console.log('  - Environment: existing + profile vars\n');

      const executable = args[executableIndex];
      const execArgs = args.slice(executableIndex + 1);
      console.log(`Would execute: ${executable} ${execArgs.join(' ')}`);
      console.log('With environment:');
      Object.entries(envVars).forEach(([key, value]) => {
        console.log(`  ${key}=${value}`);
      });
    }
  } catch (error) {
    console.error(`✗ Error: ${error.message}`);
    process.exit(1);
  }
}

main();
