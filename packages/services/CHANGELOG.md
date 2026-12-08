# Changelog

## 1.0.0 (2026-12-08)


### Features

* add SUI as a fifth watch-only chain ([5401454](https://github.com/cteic/stackr/commit/54014544f736a72643f705bf09bd5c85f31cf3a1))
* **features:** introduce @stackr/features view-model layer ([17f3c82](https://github.com/cteic/stackr/commit/17f3c82efb2738f9e997a43ce707d103d62e81be))
* **health:** add Arkadiko liquidation-health adapter ([c5aa3e8](https://github.com/cteic/stackr/commit/c5aa3e805ac163f50033be69eb415c64727f48a4))
* **health:** add Kamino (Solana) liquidation-health adapter ([c512594](https://github.com/cteic/stackr/commit/c5125944ce014badb6d0e9d3d8c88399ea7721b4)), closes [#46](https://github.com/cteic/stackr/issues/46)
* **health:** add Zest + Granite (Stacks) liquidation-health adapters ([bad00ea](https://github.com/cteic/stackr/commit/bad00eae76e647d1300c0a687674145e924ecf9b)), closes [#46](https://github.com/cteic/stackr/issues/46)
* **health:** Arkadiko liquidation-health adapter ([d146440](https://github.com/cteic/stackr/commit/d146440f08d9c9918fe23aba489040b2895ca430))
* **health:** Kamino (Solana) liquidation-health adapter ([fdce057](https://github.com/cteic/stackr/commit/fdce057a90db60904b35d1e3aa17b8a8a7435006))
* **health:** liquidation-health foundation + Aave v3 adapter + UI ([4cb5a7d](https://github.com/cteic/stackr/commit/4cb5a7dc3bcf32eccfeda6233a3cb43c2f8d9e5f))
* **health:** liquidation-health foundation + Aave v3 adapter + UI ([6826708](https://github.com/cteic/stackr/commit/6826708566116b00243d7adfdbf777b66eac3052)), closes [#46](https://github.com/cteic/stackr/issues/46)
* **health:** Zest + Granite (Stacks) liquidation-health adapters ([e64fe87](https://github.com/cteic/stackr/commit/e64fe87a2c9d987723bbf27b12755e9efd2f66eb))
* NFTs & collectibles — Stacks SIP-9 with inline media (phase 1) ([2a4c866](https://github.com/cteic/stackr/commit/2a4c866b226f034c37b3d052de6f5c2d2fe59d00))
* **services,ui:** add ServiceError union, fetch wrapper, and ErrorBoundary ([8bb755d](https://github.com/cteic/stackr/commit/8bb755d1e402239d6406c9c9ecf553e82b29c5e7))
* **services,ui:** add ServiceError union, fetch wrapper, and ErrorBoundary component ([ed726ab](https://github.com/cteic/stackr/commit/ed726ab14939a92b1ec509782b083e29fa8d8ded))
* **services:** add Kraken v2 ticker socket for live prices ([65f7c8d](https://github.com/cteic/stackr/commit/65f7c8d20c14cbd3f258f6800009348a54b023fc))
* **services:** add NftAdapter port and Stacks SIP-9 adapter ([0440341](https://github.com/cteic/stackr/commit/0440341555b5543ee5159c1b95005ca9a2fe2a71)), closes [#93](https://github.com/cteic/stackr/issues/93)
* **services:** add SUI balance and transaction adapters ([7a9a31d](https://github.com/cteic/stackr/commit/7a9a31d2a7d286ba18efce266480e03a3b67ea6f))
* **web:** add in-app Bitcoin transaction details ([0a51ca2](https://github.com/cteic/stackr/commit/0a51ca29cd300f067c13cfaa9424fb3db1990fda))
* **web:** app-owned server-side keys for Etherscan + Alpha Vantage ([14725a0](https://github.com/cteic/stackr/commit/14725a07ec06fb06569bb429e718977d4412b1a3))
* **web:** complete the Solana slice with Query-backed data and Jotai state ([#214](https://github.com/cteic/stackr/issues/214)) ([01a098e](https://github.com/cteic/stackr/commit/01a098ec020706df4f450f42d4d7a607ceb4054b))
* **web:** in-app Bitcoin transaction detail page ([af3742e](https://github.com/cteic/stackr/commit/af3742e2db34b19aa07a11d38d06e377d577c796))
* **web:** include gold and manual assets in the dashboard total ([e460ee2](https://github.com/cteic/stackr/commit/e460ee2d11ee05ba208398ee610abb0ea6340500))
* **web:** include gold and manual assets in the dashboard total ([ae1c981](https://github.com/cteic/stackr/commit/ae1c98125201855fca7b795078f003b172987493))
* **web:** merge Market and Charts into one Markets page ([e310f61](https://github.com/cteic/stackr/commit/e310f614b2e5f1ebc5c8bb7dfb5848c3a1b80383))
* **web:** proxy Alchemy Ethereum RPC server-side ([fb478af](https://github.com/cteic/stackr/commit/fb478af919ce33cc07e70ca3019eef148431da01))
* **web:** proxy Alchemy Ethereum RPC server-side ([96635b0](https://github.com/cteic/stackr/commit/96635b07b9a7d4a033f411d0e1d86927b4f8af1c)), closes [#95](https://github.com/cteic/stackr/issues/95)
* **web:** route Hiro reads through a same-origin proxy with the app key ([d290bf3](https://github.com/cteic/stackr/commit/d290bf3283eb612f3548e8fa37fedd90ae59650a))
* **web:** route Hiro reads through a same-origin proxy with the app key ([37adaf0](https://github.com/cteic/stackr/commit/37adaf00e96c9bdba64a0174af99a97ed0d5d6ea))


### Bug Fixes

* **alerts:** integrate fair sweeps and row validation ([50314ae](https://github.com/cteic/stackr/commit/50314aecb6c0fa50b73c504de5ac8c49d565e4aa))
* **alerts:** integrate fair sweeps and row validation ([f819a47](https://github.com/cteic/stackr/commit/f819a47e093f65d7acebc274b7574ca4b30462a0))
* **ci:** measure the bundle budget on Next 16 and unblock CI ([8148bc4](https://github.com/cteic/stackr/commit/8148bc44f90b077a28bff33021770a10c32d36b1))
* **deps:** clear the zod and decode-uri-component audit gate failures ([bfcf618](https://github.com/cteic/stackr/commit/bfcf618f923103dc54788be74bd588e1744d618c))
* **services:** central address guard + widget error boundary ([459b552](https://github.com/cteic/stackr/commit/459b552caaa31f714111d2b5c28a60af9d705390))
* **services:** central address guard + widget error boundary ([339898b](https://github.com/cteic/stackr/commit/339898bad1e8e97ec17ab9914b5c9e5ac1b782a0))
* **services:** convert base-unit amounts with exact BigInt math ([aa53c62](https://github.com/cteic/stackr/commit/aa53c62e593450a8c90b3a3712c7a6b3b015b498))
* **services:** convert base-unit amounts with exact BigInt math ([afc0872](https://github.com/cteic/stackr/commit/afc08724db53e8071121056e9aec60acb15f6d72))
* **services:** model SOL lamports and BTC satoshis as strings end-to-end ([c2f4330](https://github.com/cteic/stackr/commit/c2f433093ce78740b8403390e1e422e37be7c9d3))
* **services:** model SOL lamports and BTC satoshis as strings end-to-end ([c415a33](https://github.com/cteic/stackr/commit/c415a331c2621075664259a7c4ff41fe7959b546))
* **services:** net watched inputs against outputs for BTC feed direction ([6e0ff88](https://github.com/cteic/stackr/commit/6e0ff888a6533d0ccd332f7f74598c6e2e8ab51a))
* **services:** net watched inputs against outputs for BTC feed direction ([d1165e8](https://github.com/cteic/stackr/commit/d1165e8ba3c11ab0e3537e9fc01a2ed1ec08010a))
* **services:** point Kamino health adapter at the live obligations route ([addd51a](https://github.com/cteic/stackr/commit/addd51a0cd1d100754fcd6e4a65a63f929c78622))
* **services:** point Kamino health adapter at the live obligations route ([91cd687](https://github.com/cteic/stackr/commit/91cd687b7efa26e4e45b7e6f2848901c2398678b))
* **services:** reject a stock quote with no price instead of valuing it at 0 ([b95fe79](https://github.com/cteic/stackr/commit/b95fe79bbd95c24041caebae63e5eb30eb0b6993))
* **services:** reject a stock quote with no price instead of valuing it at 0 ([39fb119](https://github.com/cteic/stackr/commit/39fb1190adefef34f38d1717945c21d17f115e2e))
* **services:** report incomplete Bitcoin activity without a direction ([0ac2f05](https://github.com/cteic/stackr/commit/0ac2f059b6a2d92008d21f167353b3d64355786f))
* **services:** route SOL portfolio reads through the Helius proxy ([4363990](https://github.com/cteic/stackr/commit/4363990920fda8cc67481df5c6b3633818e444df))
* **services:** route SOL portfolio reads through the Helius proxy ([1e9dc04](https://github.com/cteic/stackr/commit/1e9dc043076c64e08457dab4aa1c6d82b1975832))
* **services:** stop showing the usd gold price as the display currency ([7a3f8d1](https://github.com/cteic/stackr/commit/7a3f8d109e3951af8cfb5317380be8e57ed6a6ba))
* **services:** stop showing the usd gold price as the display currency ([6109c2d](https://github.com/cteic/stackr/commit/6109c2d08e1fdcbeb4fa0a8a94d2b64168e22db3))
* **services:** validate address at boundary and encode URI segments in fetch URLs ([7876a06](https://github.com/cteic/stackr/commit/7876a0682408a7735065a8d4caf20fe30b67f1cc))
* **services:** validate wallet address at boundary and encode URI segments ([e1bb21b](https://github.com/cteic/stackr/commit/e1bb21b3704cfda6cce98abf8ab35ce03d54beb4))
* **web:** detect current Zest market positions ([b82007f](https://github.com/cteic/stackr/commit/b82007f324fcfbe983e73854dffc68e938087e97))
* **web:** detect current Zest market positions ([53cd0dc](https://github.com/cteic/stackr/commit/53cd0dcb34e1b5122b5559c6f74c950484174e5d))
* **web:** fleet-wide proxy rate limiting + edge caching for stock data ([d26ed60](https://github.com/cteic/stackr/commit/d26ed6088c116393f46a60595f600870dd4eccf8))
* **web:** preserve incomplete and mixed Bitcoin transaction details ([ba1c8e9](https://github.com/cteic/stackr/commit/ba1c8e97697da382dc8378e529174248af614b7e))
* **web:** validate select values and addresses without type casts ([f362aba](https://github.com/cteic/stackr/commit/f362abaa614b58c54537d81ec65295a5ad32658d))
* **web:** validate select values and addresses without type casts ([c6105cf](https://github.com/cteic/stackr/commit/c6105cfe3e02dbd562c398cc4b02c252a0c5d245))


### Performance Improvements

* **services:** reuse Intl formatters instead of building one per call ([4416603](https://github.com/cteic/stackr/commit/441660325b4c7da1f81dc06235211a9b980ce95f))
* **web:** measure and cut render cost of the market components ([8db2516](https://github.com/cteic/stackr/commit/8db25165b575ff500898303f2f3991d4ffd0c4d9))
