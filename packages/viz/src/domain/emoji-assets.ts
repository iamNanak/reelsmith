/**
 * The emoji pack for emoji pops: Noto Emoji's 512 px colour PNGs (Apache-2.0 images, from
 * googlefonts/noto-emoji at a pinned release commit), downloaded on demand through the asset
 * store as one asset, `emoji:noto`, with a sha256 per file. Shaped like platform's
 * AssetManifest; the mcp composition root adds it to the store.
 */

export const EMOJI_KIND = 'emoji';
export const EMOJI_PACK_ID = 'emoji:noto';

/** noto-emoji release v2026-09-24-unicode18_0. */
const COMMIT = 'e20cbc2bbec1926686be9f9bee7d1d2cfa1fea0e';
const BASE = `https://raw.githubusercontent.com/googlefonts/noto-emoji/${COMMIT}/2D/png/512`;

/** code point(s), sha256, bytes: every emoji the keyword table uses. */
const FILES: readonly (readonly [string, string, number])[] = [
  ['1f30d', '46aeaf78257837d0a16f97c3cf160f99245e070dc93a66d56ab1fcd3b18daf29', 51812],
  ['1f389', 'ef246b8111cc01763eafa4baf3ce30dac8449a1935a8096d646feb2e7e5461b4', 31568],
  ['1f3ac', 'dd9adba6c60a338fc6f85e154acec4b7f8b775ff4946831295093818b9ee72d6', 11229],
  ['1f3af', '18897a776f75e83f9481d0b64272b44c3365cfb267964c30fc2a5136e1a988f2', 21789],
  ['1f3c6', 'ef8d8dabb2b9f5629d3ba9420969a9d1e70508b76bce59f9f87b2818202b0829', 21316],
  ['1f440', '5dad11e1033a02196a2da35a13209677f978c9dc618c2f1eb86f07daf56747f2', 15558],
  ['1f4a1', '8b7fc88edd77559d3357676a33c97d9edb52930b98e77cf4488b06165524d123', 17872],
  ['1f4aa', 'a3a130f911985689d3a45c9ccd35ad3e3e76b338b74a97f2788a5bd64095aab9', 17840],
  ['1f4af', '37c3ac8d9ab3b9b38935320bcc6d6bb0c0d9025372a5d3059958dc54151fe0b0', 14372],
  ['1f4b0', 'd53b65b4441fc5cd167da3be5681491912c3867ac6234e8598f2b0a35509aa9b', 15592],
  ['1f4b8', '7856cd919ce5ebcf8f4d76e365105fbb06276bd568ec21ec98c169a2695b479c', 30933],
  ['1f4c8', 'de9b3a235069d09c55c391fa9740e37140fe5b02ded6b9066e89a2fa5a5926a5', 8146],
  ['1f4f1', 'd81cc3aa9b09cb7b4e3ae99d341dcadb18023f824704be9814af073e7ef021c4', 7694],
  ['1f525', '961bd999ffe3518f728f675091812a7f601941c49260b67d480f31794cbf0dd2', 35332],
  ['1f602', 'f72d91c9ae2f62261b76021aaf7632ba855ca342b82d22109f8b77a028464447', 37996],
  ['1f605', '55c7211249efac2f160eb538dd01f585c11a7e6c06610eaedeed363415e10fb5', 37616],
  ['1f60d', '3ee045e1759fe7d466ea00ea16232fa42d70c92e0e1a7b7f2643249c463b71e0', 37004],
  ['1f60e', '542ca1bdbcb831a026a9139ef75dacb609867170d06a487e3ae9c7a4ec22b4c6', 30990],
  ['1f621', '00ffe70761216536c58d2b154a62d66bb6fae58373f1df94bad371c260d7c2d6', 49368],
  ['1f62d', '2fb3a1ca216e152ab4721dc6c2f502ee0bdcd35386aa250418caa4965188eaa6', 36208],
  ['1f631', '65f793ae604dfeaf1f18a3b8b58c4bf4ec90169420e6f50d9e117c1b96ad3ea3', 43375],
  ['1f634', 'c477b2f34065005da814147f99f13aee272fe3a33e597017511bec2d7d4aa890', 36109],
  ['1f64c', 'd82b531ae5c166ecd36a274014b7d5d1c432f7b1b070af4c7c7fadcbb2f1bf3d', 17844],
  ['1f64f', '3caf474b7800557aba919ad50061f56ff8b38232fbb4ebfbf52b5d911c8880d4', 16933],
  ['1f680', '1171fbd2ec139ce22f4ca9de45b1ad52aced28cb0859a25e3b2f840fd66fec7e', 36067],
  ['1f6ab', 'e3e4c213b6fb9d3558db776d06212ca936094bb4a86f180b46844a1ca7cea63f', 16995],
  ['1f914', 'b7a0a21f48dbda12c7b07cd6f52cf146f932e2a94fedf78b9eabefad399e04c9', 42466],
  ['1f916', '98f6f4bdbd98d55100c0c379a25a70f63d347fb869e8e55d6f7b6bb8c1b1bc3b', 15379],
  ['1f91d', '355d804422cee46b4392de9303583cb6825e1b04352a9dcd70c9124a92de3be8', 21691],
  ['1f92f', '9a37f3ef091c6ce08fe8333a13a3912fae9b992a8857cec58124cee2a4ef1d2a', 45335],
  ['1f973', '8462b23eacf37dbe842ce05405f94d019fbe64fb227f5c21bfe517fd89c1ba82', 47025],
  ['1f9e0', '7c247ed2e47a95da82a1ab07714f730473f15b208cd123458ddc8428107537b4', 24978],
  ['23f0', 'da1428aac9465bac3c08ccec0f95612dfd51e2f15150ea967e52ee6dd0a7b8df', 27717],
  ['26a0', '71a956aaa4f3cd0fc078eaccac46010f919a342094fa840f29bff915f3877647', 9954],
  ['26a1', '102abe324f9bc8d4a1d49a72277a17b155314ae86cccb2fe82935795a88cb5ca', 13350],
  ['2705', '15498400df3a3df6255ec1de724a4ec0da2bedb1f9d799f5d0accab7eab07603', 10391],
  ['274c', 'f0807f27df1e90a027a19e862d04845a4a885a200fa64f37c1a8e349266c3cf3', 11774],
  ['2764', '79c60b2176040ee485b9b28183eaee52df95d26659478e6bbc33839888009b92', 12382],
];

/** The file an emoji is saved as, relative to the emoji folder. */
export function emojiFileName(code: string): string {
  return `noto/emoji_u${code}.png`;
}

/** Every emoji code the pack holds, sorted. */
export function packEmojis(): string[] {
  return FILES.map(([code]) => code);
}

export function emojiAssetManifest() {
  return {
    kind: EMOJI_KIND,
    dir: 'emoji',
    entries: [
      {
        id: EMOJI_PACK_ID,
        kind: EMOJI_KIND,
        title: 'Noto Emoji (colour PNGs for emoji pops)',
        licence: 'Apache-2.0',
        sourcePage: 'https://github.com/googlefonts/noto-emoji',
        files: FILES.map(([code, sha256, size]) => ({
          path: emojiFileName(code),
          url: `${BASE}/emoji_u${code}.png`,
          sha256,
          size,
        })),
      },
    ],
  };
}
