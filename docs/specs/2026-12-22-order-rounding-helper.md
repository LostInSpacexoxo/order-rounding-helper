# Order rounding helper v0.1.0

## Goal

Expose read-only public spot and linear perpetual instrument metadata and deterministic order previews through a Node 20+ TypeScript ESM package and CLI.

## Decisions

- Map exchange-native product records to exact decimal strings. Quantity step and bounds use the native order unit (base on spot, contracts on perp). Contract size converts that unit to base. Preserve unavailable optional bounds as null. Reject incomplete, ambiguous or unsupported matches.
- Use decimal.js for arithmetic. Apply price policy before budget conversion. Support price-less market previews and report checks requiring a price. Keep all networking behind public SDK metadata methods. Offer an opt-in memory cache and offline fixtures.
- Isolate failures by venue. Publish only compiled ESM and declarations, the README, license and package manifest.

## Acceptance criteria

- Both markets on all six venues have typed rule lookup, native-unit validation and fixture-backed previews.
- CLI supports per-venue comparisons, machine-readable results and meaningful exit codes.
- README includes install/build instructions, verified output, public API conventions and SDK links.

## Test plan

Run typecheck and network-blocked parser, rounding, CLI and README tests. Provide a separate opt-in public BTC metadata smoke script. Check package contents, install the tarball offline and invoke its bin and ESM exports. Respect the standing restriction on contacting production services during development.
