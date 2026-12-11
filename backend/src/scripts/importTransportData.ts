import 'dotenv/config';
import mongoose from 'mongoose';
import {readFile,stat} from 'node:fs/promises';
import {validateTransportData,importTransportData,parseTransportFile} from '../services/transportData.js';
const path=process.argv[2];
if(!path)throw new Error('Usage: tsx src/scripts/importTransportData.ts source.json|source.csv [--apply --licensed]');
if((await stat(path)).size>5*1024*1024)throw new Error('Transport file exceeds 5 MB');
const raw=parseTransportFile(await readFile(path,'utf8'),/\.csv$/i.test(path));
const data=validateTransportData(raw);
console.log({valid:data.length,mode:process.argv.includes('--apply')?'apply':'dry-run'});
if(process.argv.includes('--apply')){
 if(!process.argv.includes('--licensed'))throw new Error('Confirm source permission for storage/reuse with --licensed; licenseUrl must document permission.');
 if(!process.env.MONGODB_URI)throw new Error('MONGODB_URI is missing');
 try{await mongoose.connect(process.env.MONGODB_URI);console.log(await importTransportData(data));}finally{await mongoose.disconnect();}
}
