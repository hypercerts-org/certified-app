# Vendored `@hypercerts-org/sdk`

`@hypercerts-org/sdk` is not published to npm yet. Until it is, `certified-app` installs a packed tarball from this directory (`"@hypercerts-org/sdk": "file:vendor/hypercerts-org-sdk-0.0.0.tgz"`).

## Updating the tarball

From a checkout of `hypercerts-org/sdk` on the target commit:

```bash
pnpm install
pnpm build
pnpm pack --pack-destination /path/to/certified-app/vendor
```

Then in `certified-app`, run `pnpm install` to refresh `pnpm-lock.yaml`, and verify:

```bash
pnpm lint && pnpm typecheck && pnpm test && pnpm build
```

Record the upstream commit SHA in the commit message when bumping this tarball.

# Vendored `@hypercerts-org/certified-group-service` (temporary)

`hypercerts-org-certified-group-service-0.0.0-tech-959.tgz` is the CGS bindings package built from `hypercerts-org/certified-group-service` branch `holke/tech-959-public-membership` (public group membership, TECH-959). Once that release is published to npm, replace it with the published version in `package.json` and delete the tarball:

```bash
pnpm add @hypercerts-org/certified-group-service@<published version>
rm vendor/hypercerts-org-certified-group-service-0.0.0-tech-959.tgz
```

To rebuild it from a CGS checkout: `pnpm client:generate`, `pnpm --filter @hypercerts-org/certified-group-service build`, then `npm pack --pack-destination /path/to/certified-app/vendor` in `packages/certified-group-service` and rename the file as above.
