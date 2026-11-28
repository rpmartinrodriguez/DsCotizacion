
export const defaults=Object.freeze({goal:10,reward:'',mode:'purchase',minimum:0,perAmount:1000,birthdays:true,promotions:true});
export function programRef(db,origin,prod,hash){return db.collection('dsLoyaltyProgram'+(prod?'Live':'Test')).doc(hash(origin));}
export function programSettings(data){const d=data||{};return {goal:Number.isInteger(d.goal)&&d.goal>=1&&d.goal<=100?d.goal:defaults.goal,reward:typeof d.reward==='string'?d.reward.slice(0,100):'',mode:d.mode==='amount'?'amount':'purchase',minimum:Number.isFinite(d.minimum)&&d.minimum>=0?d.minimum:0,perAmount:Number.isFinite(d.perAmount)&&d.perAmount>=1?d.perAmount:1000,birthdays:d.birthdays!==false,promotions:d.promotions!==false};}
export function validProgram(d){return Number.isInteger(d.goal)&&d.goal>=1&&d.goal<=100&&typeof d.reward==='string'&&d.reward.length<=100&&['purchase','amount'].includes(d.mode)&&Number.isFinite(d.minimum)&&d.minimum>=0&&d.minimum<=100000000&&Number.isFinite(d.perAmount)&&d.perAmount>=1&&d.perAmount<=100000000&&typeof d.birthdays==='boolean'&&typeof d.promotions==='boolean';}
export function earned(amount,p){return amount<p.minimum?0:p.mode==='amount'?Math.min(1000,Math.floor(Math.round(amount*100)/Math.round(p.perAmount*100))):1;}
export function movementStamps(v){return Number.isSafeInteger(v.stampsAwarded)&&v.stampsAwarded>=0?v.stampsAwarded:1;}
export function progress(n,p){return n>=p.goal?(p.reward?'Objetivo alcanzado · '+p.reward:'Objetivo alcanzado'):'Te faltan '+(p.goal-n)+' sellos'+(p.reward?' para '+p.reward:'.');}
