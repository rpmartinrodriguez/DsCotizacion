const norm=s=>String(s||'').trim().toLocaleLowerCase('es-AR').normalize('NFC');
export function eligibleReward(product,mode,p){
 const categories=String(p.rewardCategories||'').split(',').map(norm).filter(Boolean);
 return Number.isInteger(p.rewardPercent)&&p.rewardPercent>0&&p.rewardPercent<=99&&mode!=='entera'&&categories.length>0&&(categories.includes('*')||categories.includes(norm(product?.categoria)));
}
export function rewardDiscountCents(price,pct){
 if(!Number.isFinite(price)||price<=0||!Number.isInteger(pct)||pct<1||pct>99)return 0;
 const cents=Math.round(price*100);return Math.min(cents-1,Math.round(cents*pct/100));
}
export function balanceAfterReversal(balance,added,spent=0){
 const result=balance-added+spent;if(!Number.isSafeInteger(result)||result<0)throw Error('Los sellos de esta compra ya se utilizaron. Revisá el canje posterior antes de anularla.');return result;
}
