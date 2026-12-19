/** Pinned immutable B source receipts measured on the locked local workerd engine; not hosted attestation. */
export const STAFF_AUTH_SCHEMA_MANIFEST = Object.freeze([
  {
    "name": "0001_staff_auth.sql",
    "sha256": "ef748dfce6c227af63e929c8dae277593fa47965028b58230902477918623bcf",
    "schemaSha256": "80c7c5bdf9e8ba530ed23f54ab286fef11c9943f6e2deb0573382b5605e14ebe"
  },
  {
    "name": "0002_staff_auth_row_caps.sql",
    "sha256": "e19a35515a16d3b0823b9b6784f0c6e13d182f5e71f0ee2b20c86a0729bd145c",
    "schemaSha256": "1325e27736120b4ef75b6499b7404b617b42d4c91f72e3ecf5e9d72cfd6a6620"
  }
].map(row => Object.freeze(row)));
