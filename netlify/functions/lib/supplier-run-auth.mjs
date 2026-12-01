import {createHmac,timingSafeEqual} from 'node:crypto';
import {readServiceAccount} from './push-admin.mjs';
export function runSignature(day,at){return createHmac('sha256',readServiceAccount().privateKey).update('supplier-run-v2|'+day+'|'+at).digest('hex');}
export function validRunSignature(day,at,sig){if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isSafeInteger(at)||Math.abs(Date.now()-at)>120000||!/^([a-f0-9]{64})$/.test(sig||''))return false;return timingSafeEqual(Buffer.from(runSignature(day,at),'hex'),Buffer.from(sig,'hex'));}
