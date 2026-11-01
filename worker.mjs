import {createWorker} from './src/keyword-worker.mjs';
import seed from './seed.json' with {type:'json'};
export default createWorker({seed});
