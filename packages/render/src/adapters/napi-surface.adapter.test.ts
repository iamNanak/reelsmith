import { surfaceContract } from '../../test/contract/surface.contract.js';
import { createFakeSurface } from '../../test/fakes/fake-surface.js';
import { createNapiSurface } from './napi-surface.adapter.js';

surfaceContract('fake', createFakeSurface);
surfaceContract('@napi-rs/canvas', createNapiSurface);
