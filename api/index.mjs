import {createPublicHandler} from '../src/keyword-cloud-api.mjs';
import seed from '../seed.json' with {type:'json'};
export default createPublicHandler({seed});
