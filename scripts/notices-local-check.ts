import {strict as assert} from 'node:assert';
import {localNoticeList,postLocalNotice} from '../src/game/localNotices';
class Store {
 data=new Map<string,string>();blocked=false;
 getItem(k:string){if(this.blocked)throw Error('blocked');return this.data.get(k)??null;}
 setItem(k:string,v:string){if(this.blocked)throw Error('blocked');this.data.set(k,v);}
}
const s=new Store() as unknown as Storage, start=1_000_000;
assert(postLocalNotice(s,'b:15','Алиса','Привет соседям',start).ok);
assert.equal(localNoticeList(s,'b:15',start)[0].text,'Привет соседям');
assert.deepEqual(localNoticeList(s,'b:16',start),[]);
assert.equal(postLocalNotice(s,'b:16','Алиса','Привет всем',start+600000).error,'cooldown');
assert.deepEqual(localNoticeList(s,'b:15',start+600000),[]);
assert(postLocalNotice(s,'b:16','Алиса','Ещё запись',start+3600000).ok);
assert.equal(postLocalNotice(s,'b:17','Алиса','https://example.com',start+7200000).ok,false);
s.setItem('los.interior-notices.v1','{broken');assert.equal(postLocalNotice(s,'b:17','Алиса','Запись',start+7200000).error,'storage');
(s as unknown as Store).blocked=true;assert.equal(postLocalNotice(s,'b:17','Алиса','Запись',start+7200000).error,'storage');
console.log('✓ одиночные объявления: изоляция досок, хранение, срок, пауза, фильтр и ошибка хранилища');
