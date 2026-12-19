# Changelog

## [0.3.0](https://github.com/cteic/stackr/compare/v0.2.0...v0.3.0) (2026-12-19)


### Features

* **collectibles:** add Bitcoin Ordinals viewer and media player ([ecdf7f1](https://github.com/cteic/stackr/commit/ecdf7f197cdd6983d2fbbdef7aec3df75ecb6853))
* **collectibles:** add Bitcoin Ordinals viewer and media player ([1942313](https://github.com/cteic/stackr/commit/19423131eb1399c8c71a4f232fa0e2c694658130))
* **collectibles:** add self-hosted ord support and graceful unconfigured fallback ([2c2a9b6](https://github.com/cteic/stackr/commit/2c2a9b6133630ca8806de46016495f5c8b73a5ba))
* **collectibles:** paginate Ordinals, preview text/HTML, show on dashboard ([d07e4b0](https://github.com/cteic/stackr/commit/d07e4b0e560ccf1cdf63b85dcbc866632912f5ad)), closes [#93](https://github.com/cteic/stackr/issues/93)
* demo polish, Kraken tokenized ETFs, and Foundry-aligned mobile wallet UI ([7ad5394](https://github.com/cteic/stackr/commit/7ad5394b6b4c7758210a70a5baee30a76f71ac3e))
* **mobile:** add Receive QR modal and multi-currency selector ([ed3fb9b](https://github.com/cteic/stackr/commit/ed3fb9bcb8358e6b90a6c4a639deac118ed57f5c))
* **mobile:** add Receive QR, multi-currency selector, seed restore, and RN service URL fix ([3c293e8](https://github.com/cteic/stackr/commit/3c293e8ded41b347cc0fadad4ce0ee9bfd43cad6))
* **mobile:** add self-custody seed phrase restore flow ([34d7ed4](https://github.com/cteic/stackr/commit/34d7ed43936d1a6cb54b91052a73f337e1926282))
* **mobile:** migrate screens to @stackr/wallet-ui with copy and privacy mode ([e305926](https://github.com/cteic/stackr/commit/e305926bb00e21150125ec60b74edc66eb5ebfea))
* **wallet-ui:** adopt Foundry Tamagui component APIs and platform fonts ([a9b31d0](https://github.com/cteic/stackr/commit/a9b31d0f983d2c64b66e63ef4dba56805defa9ed))
* **wallet-ui:** build the Light and Terminal themes from @cteic/tokens roles ([d09891b](https://github.com/cteic/stackr/commit/d09891be1a719f6dba93d3b03131d3897ac0da92))
* **wallet-ui:** build the Light and Terminal themes from Foundry roles ([3202fe1](https://github.com/cteic/stackr/commit/3202fe1ea292add743285f93515332da4aa1ad09))
* **web:** add Kraken tokenized ETFs and equities to markets and holdings ([878c0c1](https://github.com/cteic/stackr/commit/878c0c1b4893e8bfe129191200254c52b4f09597))
* **web:** bound stock-to-flow prices and label chart series ([96c4034](https://github.com/cteic/stackr/commit/96c403495a010944f83bc626ec799379702c423b))
* **web:** bound stock-to-flow prices and label chart series ([0798ed2](https://github.com/cteic/stackr/commit/0798ed2cd250fcfaeec277fe8c1c155acef57d3e))
* **web:** compare Bitcoin stock-to-flow with STX, ETH and SOL ([ce6fb23](https://github.com/cteic/stackr/commit/ce6fb231db9f19a502530313314c72bd7e926d11))
* **web:** compare Bitcoin stock-to-flow with STX, ETH and SOL ([a2375f4](https://github.com/cteic/stackr/commit/a2375f403b2c23cdd6af077b52835485d75f6b9f))


### Bug Fixes

* **collectibles:** show unavailable Ordinals lookups ([672adbc](https://github.com/cteic/stackr/commit/672adbc8691178a2f7998075a602f4d3c8cc323e))
* **markets:** distinguish daily candle date labels ([643db9e](https://github.com/cteic/stackr/commit/643db9eb277c679c87c3807ea17dd3cccd9a7674))
* **markets:** distinguish daily candle date labels ([868be04](https://github.com/cteic/stackr/commit/868be044677a718803ec29f86c2ba31cfae18098))
* **markets:** keep tokenized prices within the selected range ([7e7b620](https://github.com/cteic/stackr/commit/7e7b620020b3d4544c368d758a2a12367dafb485))
* **markets:** use UTC for candle axis dates ([f5004d0](https://github.com/cteic/stackr/commit/f5004d0373c56d7e7b4d3cf202b77a0b470a816e))
* **mobile:** address review findings on restore, privacy policy, and tests ([4a7924f](https://github.com/cteic/stackr/commit/4a7924f2db5ad8b08dcd9670dcf5fa74b090d147))
* **mobile:** expose and enforce disabled wallet buttons ([85ec1ad](https://github.com/cteic/stackr/commit/85ec1ad483ed5872e17beb3146965159777e36fb))
* **mobile:** keep the seed until its replacement is stored ([a44a659](https://github.com/cteic/stackr/commit/a44a6593f27ef43be24727ee2d8b9182111a0a81))
* **mobile:** make small text readable and colour the spinner ([b79cb46](https://github.com/cteic/stackr/commit/b79cb46d4e335153b8549e2b0fb12de9f37842ad))
* **mobile:** make small text readable and colour the spinner ([c138d7a](https://github.com/cteic/stackr/commit/c138d7a92502a0441a48bd4698214adb06647dcd))
* **mobile:** move sign screen test out of Expo Router app directory ([dc771bd](https://github.com/cteic/stackr/commit/dc771bd545d34b01feb061dfb90ec6536c3f6ea7))
* **mobile:** preserve Maestro E2E button and banner labels after wallet-ui migration ([0a738ae](https://github.com/cteic/stackr/commit/0a738ae763c1b1f464d806dd76cbd8d9309fb981))
* **mobile:** raise recovery phrase grid text to readable type tokens ([32e2506](https://github.com/cteic/stackr/commit/32e2506b2a8c08b1e69d9d6d95c80f7ba71086af))
* **mobile:** scroll long signing requests so fields and actions are not clipped ([08c7d08](https://github.com/cteic/stackr/commit/08c7d08c4cb57fd85dbc751886a8e32d0f2e1b62))
* **mobile:** step body text sizes 11, 12, 13 so size 3 reads larger than 2 ([ac1f86e](https://github.com/cteic/stackr/commit/ac1f86efe83c1f9f6f85293e97b99e2e0ab6ec9a))
* **services:** avoid relative proxy URLs in React Native and update privacy disclosure ([248b95c](https://github.com/cteic/stackr/commit/248b95cb64565260b55bb59545a70428f661bb0e))
* **services:** limit native routing to bitcoin history ([975c1e2](https://github.com/cteic/stackr/commit/975c1e23bd247167f283c79635c904c334275201))
* **services:** resolve native requests to public endpoints ([7d83200](https://github.com/cteic/stackr/commit/7d832009e1c114b5a1aa04c6af9dca81fb8cb7c9))
* **services:** route native bitcoin history requests correctly ([95dc934](https://github.com/cteic/stackr/commit/95dc93402f0fccdaac121176c97db129ffa1bc17))
* **services:** stop one bad xStock ticker hiding the rest ([381b734](https://github.com/cteic/stackr/commit/381b734d7fa3ec757cba725775ea04f94525ffb9))
* **wallet-ui:** meet WCAG AA contrast in the Light and Terminal themes ([a070386](https://github.com/cteic/stackr/commit/a07038674cb2b78e6b0b521e84cd4e24fe081a80))
* **wallet-ui:** meet WCAG AA contrast in the Light and Terminal themes ([2ec507d](https://github.com/cteic/stackr/commit/2ec507dff22c183e1efa8f62c2111f4821f60fb2))
* **web:** align wallet activity and handle incomplete demo balances ([6c3766b](https://github.com/cteic/stackr/commit/6c3766bbd33c82ceff9aa468f6d1368123bbac5d))
* **web:** align wallet activity and handle incomplete demo balances ([037ee86](https://github.com/cteic/stackr/commit/037ee86b4b584c5515d62a7c289670383f41a8c2))
* **web:** distinguish missing Bitcoin windows from comparison failures ([358b2a8](https://github.com/cteic/stackr/commit/358b2a8a48923d67c3cbee37a3d8ee7b2b664086))
* **web:** distinguish the comparison link from Markets navigation ([f081568](https://github.com/cteic/stackr/commit/f0815688faa42e63a5fbd0ce4205a8baab9b93eb))
* **web:** include the verified decoder in every Explain build ([70443ce](https://github.com/cteic/stackr/commit/70443ce595322472a472ed4c402bd30fa5d23194))
* **web:** include the verified decoder in every Explain build ([4e0b256](https://github.com/cteic/stackr/commit/4e0b2566950aece0e7133de84d6a3feca59f8fff))
* **web:** keep real prices when the live order book falls back ([e231acd](https://github.com/cteic/stackr/commit/e231acd36da28016308f1eafb966972c209e8a4f))
* **web:** keep the ord host private and bound the Ordinals list route ([85b8047](https://github.com/cteic/stackr/commit/85b8047fbd207bf34962c2e14616b0b6edb59a82))
* **web:** let the viewport determine the scrollbar width ([6eae417](https://github.com/cteic/stackr/commit/6eae417a9fec259f4819af910e237a691095a12f))
* **web:** limit CSP frame-src to the Ordinals content origins ([8c65337](https://github.com/cteic/stackr/commit/8c653372d37dd98d78b9c34c40b9cda96548c4ea))
* **web:** polish demo portfolio, unify layout, and bundle Explain decoder ([98c6876](https://github.com/cteic/stackr/commit/98c6876ce8c8a398238ebffb033f1d25033b3864))
* **web:** preserve personal holdings when clearing demo data ([6335c4f](https://github.com/cteic/stackr/commit/6335c4fefd63af4b083f04e139e983088889df18))
* **web:** read a text preview body once and reject backslash paths ([f6a1228](https://github.com/cteic/stackr/commit/f6a122893f87d886916283d243b44e240f8531dd))
* **web:** restore cached decoder assets and isolate test installs ([0592273](https://github.com/cteic/stackr/commit/05922738879c6f95f43e720a9aba6f0cba958c11))
* **web:** show an unconfigured Ordinals indexer as a quiet note, not an error ([ba08faa](https://github.com/cteic/stackr/commit/ba08faa993b536a714aff9e5f35c342cc2ee3cf9))
* **web:** time out and cap the Ordinals text preview route ([898d67e](https://github.com/cteic/stackr/commit/898d67e4b973d7e0fec24b5fe89ef988c81afc52))
* **web:** track demo origin and recover incomplete portfolio quotes ([14d3dbc](https://github.com/cteic/stackr/commit/14d3dbc9f48ab1bd1bf82401405e05695971f818))

## [0.2.0](https://github.com/cteic/stackr/compare/v0.1.0...v0.2.0) (2026-12-13)


### Features

* **features:** add the invoice view and createExplainView ([3ec5e9d](https://github.com/cteic/stackr/commit/3ec5e9dcd4817888a73c5f6d70e19b44a2f43ebe))
* **features:** add the transaction view for Explain with yours and look-alike outputs ([2dfbfec](https://github.com/cteic/stackr/commit/2dfbfecf8bff5ed7270c1262b6f742c3c62a585b))
* **features:** flag Bitcoin addresses that imitate one of the user's ([23348f7](https://github.com/cteic/stackr/commit/23348f77ed1c0fba0c25d0894840964f4124b0ec))
* **features:** reveal hidden characters in untrusted text ([3cfc447](https://github.com/cteic/stackr/commit/3cfc447ec2992519852de65cb2986caca51ad5ac))
* **features:** split the decoder headline so its description renders safely ([c510943](https://github.com/cteic/stackr/commit/c5109431f568732a3c491c86b91db53d22152e6f))
* **features:** warn about links and imitation letters in untrusted text ([ecd031c](https://github.com/cteic/stackr/commit/ecd031ccd3d585174ba3bf328eed78e23f5c9335))
* **web:** add addressPieces to split an address at its differing ranges ([3769377](https://github.com/cteic/stackr/commit/376937731d9833bf176e3f52bc92764d742c980a))
* **web:** add safe-text and transaction table components for Explain ([fcfbbde](https://github.com/cteic/stackr/commit/fcfbbde3bb42e34b77ac0db92149e9d92e11ab8d))
* **web:** add the Explain box at /labs/explain ([b6c7d58](https://github.com/cteic/stackr/commit/b6c7d5846dfcd52ed048c6464a956683fcf4901b))
* **web:** add the Explain box component with its tests ([49ac0c7](https://github.com/cteic/stackr/commit/49ac0c7688ad7bafd0b211439de38c06bef0a65b))
* **web:** add the explain_bitcoin MCP tool behind a server decoder seam ([23ddaff](https://github.com/cteic/stackr/commit/23ddaffebab16cc49074b73f8a0f139c1635823d))
* **web:** add the explain_bitcoin tool handler and server decoder seam ([bb975f8](https://github.com/cteic/stackr/commit/bb975f859e9ef8f9ca3844da6d7dd7404e6f18d6))
* **web:** load the Explain decoder once per tab, and tell absent from broken ([eb845e4](https://github.com/cteic/stackr/commit/eb845e4359ba6f48b99325255e38eca81a85e427))
* **web:** render Explain results with untrusted text shown as data ([34cb714](https://github.com/cteic/stackr/commit/34cb7142628c344f2422593eab4e66bfc87788a0))
* **web:** run Explain decodes against the user's own Bitcoin addresses ([b89c5a0](https://github.com/cteic/stackr/commit/b89c5a084f212d78e4e0c8c083b0c33ca880aa9f))


### Bug Fixes

* **bitcoin-safety:** stop flagging numbers as look-alike words ([055b9c3](https://github.com/cteic/stackr/commit/055b9c33842ef77cd59f045f2e8abe57cc7c0acc))
* **btc-hrt:** drop the default decoder exports that cannot load ([38a0163](https://github.com/cteic/stackr/commit/38a016338adf9bfb3f48c115e1b807fbe33e0b24))
* **features:** check all untrusted text in headlines and OP_RETURN data ([4e853c6](https://github.com/cteic/stackr/commit/4e853c60ca3867fc6191184277389b5c09c71db1))
* **features:** refuse a text limit that would leave text uncut ([f2455ee](https://github.com/cteic/stackr/commit/f2455ee22edd583eebff0b5d37bccc8c52778f9c))
* **features:** say whether a transaction signals RBF, not whether it can be replaced ([4db85b9](https://github.com/cteic/stackr/commit/4db85b93ac0fc4aa6de0b8f5c45798a04c688725))
* **scripts:** install the decoder safely from any checkout path ([a1d9c02](https://github.com/cteic/stackr/commit/a1d9c021555e1786081b3fd1720d941cb993c2fd))
* **web:** announce every explanation politely and split the Explain box ([7297b2c](https://github.com/cteic/stackr/commit/7297b2cb284a78413d0d531c66e95f70d69d5180))
* **web:** show (empty) for an empty description and split ExplainResult ([4c1809b](https://github.com/cteic/stackr/commit/4c1809b1f60acf28e0bf07abf94f45bb08ff3a38))
* **web:** show hidden characters in warning titles as markers ([bd2a83a](https://github.com/cteic/stackr/commit/bd2a83a77431199cd79a2640a77f91f9510a134e))

## 0.1.0 (2026-12-12)


### Features

* **queries:** add useOhlc and useBtcLongHistory hooks ([38cf50a](https://github.com/cteic/stackr/commit/38cf50aeb68082d91d9bd717c4c5c6ea86af1aad))
* **services:** add Kraken OHLC candles ([7577783](https://github.com/cteic/stackr/commit/757778368600611d945ec83952445ebb68cd7e34))
* **services:** add the full BTC price history read ([64ddcc5](https://github.com/cteic/stackr/commit/64ddcc59c2d72b9b439cf8c0b5969f3bb238f61d))
* **web:** add the BTC history route ([09f9a00](https://github.com/cteic/stackr/commit/09f9a003e22613dd9f2508d2eeb7fdd71131ba1a))
* **web:** add the chart view switch and stock-to-flow view ([11d9618](https://github.com/cteic/stackr/commit/11d9618da24e22bfcac045a8593ab54b5d22636f))
* **web:** add the Heikin Ashi candle view ([103a0c4](https://github.com/cteic/stackr/commit/103a0c47d8ffb53716f56d81ba77864584066852))
* **web:** use the trading chart preset on Markets ([728ee73](https://github.com/cteic/stackr/commit/728ee735e9f8ecea711805a8402c9fa04d136ac9))


### Bug Fixes

* **services:** reject Kraken prices that are not plain decimals ([9c72d4a](https://github.com/cteic/stackr/commit/9c72d4a756ef1ecf18fdf4c1d9506f5a68cfc330))
* **services:** validate Kraken rows in the exported normaliser ([bc578bc](https://github.com/cteic/stackr/commit/bc578bc0cd5141c1d2c76a2fc9552ad5c1d32c1d))
* **web:** answer the BTC history route when the edge cache fails ([3145fb1](https://github.com/cteic/stackr/commit/3145fb1eb003598f1ffcac60f11808f779dae3d4))
* **web:** put the chart view switch in the card header ([6630777](https://github.com/cteic/stackr/commit/6630777834d80ec5cdf451eecf6729a03c9483d2))
