# Changelog

## 1.0.0 (2026-12-04)


### Features

* ActivityController + cross-chain activity feed (issue [#74](https://github.com/cteic/stackr/issues/74) part 2) ([c47c6fa](https://github.com/cteic/stackr/commit/c47c6faaf7cbc235ed90abe374e2ac55c2746f79))
* add SUI as a fifth watch-only chain ([5401454](https://github.com/cteic/stackr/commit/54014544f736a72643f705bf09bd5c85f31cf3a1))
* **health:** add Arkadiko liquidation-health adapter ([c5aa3e8](https://github.com/cteic/stackr/commit/c5aa3e805ac163f50033be69eb415c64727f48a4))
* **health:** Arkadiko liquidation-health adapter ([d146440](https://github.com/cteic/stackr/commit/d146440f08d9c9918fe23aba489040b2895ca430))
* **health:** liquidation-health foundation + Aave v3 adapter + UI ([4cb5a7d](https://github.com/cteic/stackr/commit/4cb5a7dc3bcf32eccfeda6233a3cb43c2f8d9e5f))
* **health:** liquidation-health foundation + Aave v3 adapter + UI ([6826708](https://github.com/cteic/stackr/commit/6826708566116b00243d7adfdbf777b66eac3052)), closes [#46](https://github.com/cteic/stackr/issues/46)
* manual crypto holdings ([98a1dd9](https://github.com/cteic/stackr/commit/98a1dd971b277e651899cf7a646e8c501e656984))
* **models:** add Activity feed schema extending Transaction ([c0e82b0](https://github.com/cteic/stackr/commit/c0e82b02a354f2618f22b4e185d2c7e01d913cf6))
* **models:** add crypto holding variant ([042e668](https://github.com/cteic/stackr/commit/042e66833d5f71ee8988a0e0482eaca532028d69))
* **models:** add gold and manual asset holding schemas ([26c88de](https://github.com/cteic/stackr/commit/26c88deac672b7917ee36ae03ff004159adc8002))
* **models:** add normalized NftAsset schema ([1b828f4](https://github.com/cteic/stackr/commit/1b828f426594e1d43459d33778cb20c3f3991ced)), closes [#93](https://github.com/cteic/stackr/issues/93)
* **models:** add stock schemas for adapter boundary validation ([da50a43](https://github.com/cteic/stackr/commit/da50a43f9bef42567e5dbaa941d90871d5af8536))
* **models:** add SUI as a fifth chain ([3695ce8](https://github.com/cteic/stackr/commit/3695ce8780d06c2cdf509a6f27abec349c628608))
* NFTs & collectibles — Stacks SIP-9 with inline media (phase 1) ([2a4c866](https://github.com/cteic/stackr/commit/2a4c866b226f034c37b3d052de6f5c2d2fe59d00))
* provider anti-corruption layer and server-side Helius key proxy ([7aa8db1](https://github.com/cteic/stackr/commit/7aa8db1bc9e82a9c8172f2569712b2189aef56d2))
* **web:** add gold and manual asset holdings ([76dcd3d](https://github.com/cteic/stackr/commit/76dcd3d47ce6ff025cd872b03527c44f2e5299f7))
* **web:** add in-app Bitcoin transaction details ([0a51ca2](https://github.com/cteic/stackr/commit/0a51ca29cd300f067c13cfaa9424fb3db1990fda))
* **web:** complete the Solana slice with Query-backed data and Jotai state ([#214](https://github.com/cteic/stackr/issues/214)) ([01a098e](https://github.com/cteic/stackr/commit/01a098ec020706df4f450f42d4d7a607ceb4054b))
* **web:** in-app Bitcoin transaction detail page ([af3742e](https://github.com/cteic/stackr/commit/af3742e2db34b19aa07a11d38d06e377d577c796))


### Bug Fixes

* **alerts:** integrate fair sweeps and row validation ([50314ae](https://github.com/cteic/stackr/commit/50314aecb6c0fa50b73c504de5ac8c49d565e4aa))
* **alerts:** integrate fair sweeps and row validation ([f819a47](https://github.com/cteic/stackr/commit/f819a47e093f65d7acebc274b7574ca4b30462a0))
* **ci:** measure the bundle budget on Next 16 and unblock CI ([8148bc4](https://github.com/cteic/stackr/commit/8148bc44f90b077a28bff33021770a10c32d36b1))
* **deps:** clear the zod and decode-uri-component audit gate failures ([bfcf618](https://github.com/cteic/stackr/commit/bfcf618f923103dc54788be74bd588e1744d618c))
* **services:** net watched inputs against outputs for BTC feed direction ([6e0ff88](https://github.com/cteic/stackr/commit/6e0ff888a6533d0ccd332f7f74598c6e2e8ab51a))
* **services:** report incomplete Bitcoin activity without a direction ([0ac2f05](https://github.com/cteic/stackr/commit/0ac2f059b6a2d92008d21f167353b3d64355786f))
