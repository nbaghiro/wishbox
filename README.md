# Wishbox

An AI game maker for kids. You describe a game in your own words, and Wishbox builds it, checks that it can be finished, and lets you change it by talking.

Nothing here runs yet. The repo holds the design and the build plan, and the engine is being built from them:

- [.docs/build-plan.md](.docs/build-plan.md): the plan of record, the work units and the test strategy.
- [.docs/monorepo.md](.docs/monorepo.md): the repo layout, toolchain and rules.
- [.docs/spec/](.docs/spec/): the specs the engine is built against.
- [.docs/adr/](.docs/adr/): the decision records.
- [.docs/design/](.docs/design/): earlier design docs, kept as an archive.

The engine is a Rust core compiled to WebAssembly. Games are recipes made of eleven generic blocks, and a reviewer called Lumen checks every version before a kid plays it.
