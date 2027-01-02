# Changelog

## [0.2.0](https://github.com/voxpelli/diarie/compare/diarie-liggare-v0.1.0...diarie-liggare-v0.2.0) (2027-01-02)


### ⚠ BREAKING CHANGES

* **extensions:** `--source` and the `sources` option are replaced by `--only`, `--extension` and file arguments. `SourcePlugin` and `ContributorPlugin` are now `ExtensionPlugin`, and `due` in a contribution is `reminders`.
* **extensions:** contributors must return an object of the published shape, and can no longer modify the tasks and items they are given.

### 🌟 Features

* **extensions:** add a conformance check, and hold our own to it ([34d9a21](https://github.com/voxpelli/diarie/commit/34d9a218c52fd6a03f2d0c223efa14b2e54b065f))
* **extensions:** check, freeze and time-limit what contributors do ([8fe0c40](https://github.com/voxpelli/diarie/commit/8fe0c4047ff6970479072fc3daa9ffcee15e59ca))
* **extensions:** have one kind of extension, that adds what it has ([d9c0f0e](https://github.com/voxpelli/diarie/commit/d9c0f0e528e070b9aa3e66b74bbe019b9c7ffb26))
* **extensions:** let extensions carry a display name, description and URL ([19b435e](https://github.com/voxpelli/diarie/commit/19b435eba8fdcae6f6d819560323e48829879afc))
* **extensions:** select any source by its short name ([a494426](https://github.com/voxpelli/diarie/commit/a4944265d2af284f6d5850ca24d4dfbbbf2a0464))
* **extensions:** show evidence that an open task is already done ([5490eac](https://github.com/voxpelli/diarie/commit/5490eacf1d4bb05b4053a00d52be6529f6e5b3dc))
* **liggare:** keep recorded scope and tags without inferring ownership ([25fbf55](https://github.com/voxpelli/diarie/commit/25fbf55bcec9bea790009057927b2b740bfc13d0))
* **liggare:** show why a comment is due and explain the limits of ledger identity ([0fc01cd](https://github.com/voxpelli/diarie/commit/0fc01cdb455465c79665577b7cb691c856c3ce57))


### 🩹 Fixes

* **build:** keep packed declarations from shadowing edits in core and workspaces ([b3eb777](https://github.com/voxpelli/diarie/commit/b3eb7778b4cc026a303e363b24d5e7255da3974f))
* **cli:** smooth the edges found by using it on real projects ([21d3099](https://github.com/voxpelli/diarie/commit/21d3099f3026bfc696706603126bb2b8352f5f0e))
* **extensions:** name YAML task files by their path from the project root ([1265d3b](https://github.com/voxpelli/diarie/commit/1265d3bb58161b8843f85ea819c051baa9755be2))
* **extensions:** start git and liggare-mcp outside the project ([fe793a9](https://github.com/voxpelli/diarie/commit/fe793a956008203e94cd59d4b73fd686a991780a))
* **liggare:** derive reminders and candidates from a single MCP listing ([4c5ac3c](https://github.com/voxpelli/diarie/commit/4c5ac3c5af32b4c870f8192e12d3b04b57210542))
* **liggare:** open the ledger read-only even when the MCP server initialises its schema ([3930c26](https://github.com/voxpelli/diarie/commit/3930c26cefc05eb7193bd3d6606e4ecfbd22219e))
* **liggare:** survive a server that ended before it was stopped ([7456a66](https://github.com/voxpelli/diarie/commit/7456a66eb20a68e93c902217514753af8d55c7e6))
* make diarie-liggare a separate install and unblock releases ([d25100a](https://github.com/voxpelli/diarie/commit/d25100af8611b86cb6f635f1e073eedcc8b5ff96))


### 📚 Documentation

* **liggare:** distinguish complete ledger listings from full scans with PR 8 ([4f41473](https://github.com/voxpelli/diarie/commit/4f4147367a147d2e46c70f832074c7b25024e45b))
* **liggare:** plan to use Liggare as a library ([1e62c1f](https://github.com/voxpelli/diarie/commit/1e62c1f61c43cdc1d93919363b483272c304655b))
* **liggare:** record when the two occurrences still collapse on PR 8 ([6076605](https://github.com/voxpelli/diarie/commit/60766059878fc6984b4012fbe6048bd1cef6cf77))
* **liggare:** tell how to leave files out ([cf65d4b](https://github.com/voxpelli/diarie/commit/cf65d4b054903362681d43d0af0ed54b4b45ac5a))
* **roadmap:** contrast scoped searches, missed links and collapsed ledger entries ([7513aff](https://github.com/voxpelli/diarie/commit/7513aff01decb3808a5197c97590d4647ef69322))


### Dependencies

* The following workspace dependencies were updated
  * devDependencies
    * diarie bumped from file:../.. to 0.3.0
