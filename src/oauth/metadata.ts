import type { OAuthMetadata } from '@modelcontextprotocol/server';
import type { Config } from '../config.js';
import { SCOPES } from './scopes.js';

export function authorizationServerMetadata(config: Config): OAuthMetadata {
  const { issuer } = config;
  return {
    issuer,
    authorization_endpoint: `${issuer}/authorize`,
    token_endpoint: `${issuer}/token`,
    registration_endpoint: `${issuer}/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_basic', 'client_secret_post'],
    scopes_supported: [...SCOPES],
    authorization_response_iss_parameter_supported: true,
  };
}
