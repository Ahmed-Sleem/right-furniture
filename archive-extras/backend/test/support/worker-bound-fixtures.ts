/** Shared complete synthetic infrastructure inputs; no operational account, recipient or default config. */
import { base64url } from "jose";
import { buildAdminSite } from "../../scripts/build-admin.js";
import type { BoundWorkerApplicationInput } from "../../src/adapters/worker-application.js";
import { TEST_DISABLED_WORKER_APPLICATION_CONFIG as disabled, type WorkerApplicationConfigSource } from "../../src/worker-configuration.js";
import { TEST_P4_WORKFLOW_INPUT } from "./p4-fixtures.js";
import { TEST_P5_WORKFLOW_INPUT } from "./p5-fixtures.js";
import { TEST_ADMIN_SECURITY_INPUT } from "./access-fixtures.js";
export const host = "www.synthetic-shop.test"; export const adminHost = "admin.synthetic-shop.test";
const built = buildAdminSite();
export const adminInput = { ...TEST_ADMIN_SECURITY_INPUT, expectedAdminHost: adminHost };
const enabled: WorkerApplicationConfigSource = { ...disabled, RF_ADMIN_HOST: adminHost,
  RF_ACCESS_ISSUER: adminInput.accessIssuer, RF_ACCESS_AUDIENCE: adminInput.accessAudience, RF_ACCESS_JWKS_URL: adminInput.accessJwksUrl,
  RF_APPROVED_STAFF_EMAILS: adminInput.approvedEmails.join(","), RF_CATALOG_VERSION: TEST_P5_WORKFLOW_INPUT.catalog.version,
  RF_ENABLE_PUBLIC_WRITES: "true", RF_INSTAPAY_MODE: "manual", RF_PROOF_STORAGE_MODE: "private-r2", RF_DATABASE_TRANSPORT: "worker-hyperdrive-pg", RF_STATIC_ASSETS_MODE: "worker-assets" };
export async function input(): Promise<BoundWorkerApplicationInput> {
  return { source: { ...enabled }, p4: { ...structuredClone(TEST_P4_WORKFLOW_INPUT), allowedProductIds: ["right-sofa"] }, p5: structuredClone(TEST_P5_WORKFLOW_INPUT), workspace: structuredClone((await built).bundle),
    sitekey: "synthetic-sitekey-not-real", instapayInstructions: { version: "review-v1", recipientLabel: "Synthetic Recipient", recipientAddress: "not-a-real-recipient@example.invalid" },
    bindings: { HYPERDRIVE: { connectionString: "postgresql://rf_app@database.synthetic.test/shop" },
      RF_QUOTE_SIGNING_KEY: base64url.encode(new Uint8Array(32).fill(21)), RF_PROOF_SIGNING_KEY: base64url.encode(new Uint8Array(32).fill(47)),
      RF_TURNSTILE_SECRET: "synthetic-private-turnstile-secret", RF_WRITE_RATE_LIMIT: { async limit() { return { success: true }; } },
      RF_PRIVATE_PROOFS: { async get() { return null; }, async put() {}, async delete() {} }, ASSETS: { async fetch() { return new Response("synthetic public asset"); } },
    } };
}
