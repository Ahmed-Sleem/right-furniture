import {
  type JWTVerifyGetKey,
  type JSONWebKeySet,
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
} from "jose";

import {
  createAccessAssertionVerifier,
  validateAdminSecurityConfig,
  type AccessAssertionVerifier,
  type AdminSecurityConfig,
  type AdminSecurityConfigInput,
} from "../../src/security/admin-security.js";

export const TEST_ADMIN_SECURITY_INPUT: AdminSecurityConfigInput = {
  expectedAdminHost: "admin.synthetic.test",
  accessIssuer: "https://team.synthetic-access.test",
  accessAudience: "synthetic-access-audience",
  accessJwksUrl: "https://team.synthetic-access.test/cdn-cgi/access/certs",
  approvedEmails: [
    "owner.synthetic@example.test",
    "staff-one.synthetic@example.test",
    "staff-two.synthetic@example.test",
  ],
  maxAccessSessionSeconds: 3_600,
};

export interface SyntheticAssertionOptions {
  readonly audience?: string;
  readonly email?: string;
  readonly expiresAt?: number;
  readonly issuedAt?: number;
  readonly issuer?: string;
  readonly notBefore?: number;
  readonly omitEmail?: boolean;
  readonly omitNotBefore?: boolean;
  readonly omitSubject?: boolean;
  readonly subject?: string;
  readonly useUntrustedKey?: boolean;
}

export interface SyntheticAccessFixture {
  readonly keyResolver: JWTVerifyGetKey;
  readonly jwks: JSONWebKeySet;
  readonly config: AdminSecurityConfig;
  readonly verifier: AccessAssertionVerifier;
  createVerifier(input: AdminSecurityConfigInput): AccessAssertionVerifier;
  issueAssertion(options?: SyntheticAssertionOptions): Promise<string>;
}

/** Creates real signed, local-only assertions without a Cloudflare account or network request. */
export async function createSyntheticAccessFixture(
  input: AdminSecurityConfigInput = TEST_ADMIN_SECURITY_INPUT,
): Promise<SyntheticAccessFixture> {
  const config = validateAdminSecurityConfig(input);
  const trustedKeys = await generateKeyPair("RS256", { extractable: true });
  const untrustedKeys = await generateKeyPair("RS256", { extractable: true });
  const publicJwk = await exportJWK(trustedKeys.publicKey);
  const keyId = "p3-synthetic-signing-key";
  const jwks: JSONWebKeySet = { keys: [{ ...publicJwk, alg: "RS256", kid: keyId, use: "sig" }] };
  const keyResolver = createLocalJWKSet(jwks);
  const createVerifier = (configInput: AdminSecurityConfigInput): AccessAssertionVerifier =>
    createAccessAssertionVerifier(validateAdminSecurityConfig(configInput), keyResolver);

  return {
    keyResolver,
    jwks,
    config,
    verifier: createVerifier(input),
    createVerifier,
    async issueAssertion(options: SyntheticAssertionOptions = {}): Promise<string> {
      const now = Math.floor(Date.now() / 1_000);
      const issuedAt = options.issuedAt ?? now - 5;
      const notBefore = options.notBefore ?? issuedAt;
      const expiresAt = options.expiresAt ?? now + 600;
      const claims = options.omitEmail
        ? {}
        : { email: options.email ?? "owner.synthetic@example.test" };
      const token = new SignJWT(claims)
        .setProtectedHeader({ alg: "RS256", kid: keyId })
        .setAudience(options.audience ?? config.accessAudience)
        .setExpirationTime(expiresAt)
        .setIssuedAt(issuedAt)
        .setIssuer(options.issuer ?? config.accessIssuer);
      if (!options.omitSubject) {
        token.setSubject(options.subject ?? "staff-synthetic-opaque-id");
      }
      if (!options.omitNotBefore) {
        token.setNotBefore(notBefore);
      }
      return await token.sign(options.useUntrustedKey ? untrustedKeys.privateKey : trustedKeys.privateKey);
    },
  };
}
