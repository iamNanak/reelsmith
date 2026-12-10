import { imageDecoderContract } from '../../test/contract/image-decoder.contract.js';
import { createNapiImageDecoder } from './napi-image-decoder.adapter.js';

imageDecoderContract('napi', createNapiImageDecoder);
