# Changelog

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
* **queries:** add useOhlc and useBtcLongHistory hooks ([6544cc5](https://github.com/cteic/stackr/commit/6544cc5c9ae514e65e2c389d505bda66e3c4ca08))
* **services:** add Kraken OHLC candles ([7577783](https://github.com/cteic/stackr/commit/757778368600611d945ec83952445ebb68cd7e34))
* **services:** add Kraken OHLC candles ([726980c](https://github.com/cteic/stackr/commit/726980c9235a6a85d8d4e19bcaca3e6ef19957a8))
* **services:** add the full BTC price history read ([64ddcc5](https://github.com/cteic/stackr/commit/64ddcc59c2d72b9b439cf8c0b5969f3bb238f61d))
* **services:** add the full BTC price history read ([68bf4b4](https://github.com/cteic/stackr/commit/68bf4b4d1a7041c22a27bfd626acfc40141fec27))
* **web:** add the BTC history route ([09f9a00](https://github.com/cteic/stackr/commit/09f9a003e22613dd9f2508d2eeb7fdd71131ba1a))
* **web:** add the BTC history route ([cb5f991](https://github.com/cteic/stackr/commit/cb5f991ee4a8d5c2e5e5658c0812269268dc6946))
* **web:** add the chart view switch and stock-to-flow view ([11d9618](https://github.com/cteic/stackr/commit/11d9618da24e22bfcac045a8593ab54b5d22636f))
* **web:** add the chart view switch and stock-to-flow view ([3e1bf71](https://github.com/cteic/stackr/commit/3e1bf71b09b2fd56d669e406a28ccd50553d57f0))
* **web:** add the Heikin Ashi candle view ([103a0c4](https://github.com/cteic/stackr/commit/103a0c47d8ffb53716f56d81ba77864584066852))
* **web:** add the Heikin Ashi candle view ([8dc2328](https://github.com/cteic/stackr/commit/8dc2328fefa5aca25652fe68ec4651278b0634ea))
* **web:** use the trading chart preset on Markets ([728ee73](https://github.com/cteic/stackr/commit/728ee735e9f8ecea711805a8402c9fa04d136ac9))
* **web:** use the trading chart preset on Markets ([86bbf5b](https://github.com/cteic/stackr/commit/86bbf5b1765202875e51b41e7519be8438d4dbbe))


### Bug Fixes

* **services:** reject Kraken prices that are not plain decimals ([9c72d4a](https://github.com/cteic/stackr/commit/9c72d4a756ef1ecf18fdf4c1d9506f5a68cfc330))
* **services:** validate Kraken rows in the exported normaliser ([bc578bc](https://github.com/cteic/stackr/commit/bc578bc0cd5141c1d2c76a2fc9552ad5c1d32c1d))
* **web:** answer the BTC history route when the edge cache fails ([3145fb1](https://github.com/cteic/stackr/commit/3145fb1eb003598f1ffcac60f11808f779dae3d4))
* **web:** put the chart view switch in the card header ([6630777](https://github.com/cteic/stackr/commit/6630777834d80ec5cdf451eecf6729a03c9483d2))
