import {check,clean,integer,normalizeEmail,event,first,rows,stmt,encodeNotes} from './core.mjs';
import {config,changed,missingLaunchData} from './config.mjs';
import {orderById,orderView,listPage,normalizeContact,checkAddress} from './orders.mjs';
import {notify,notificationsEnabled} from './notifications.mjs';

const transitions={
  new:['accepted','rejected','cancelled'],accepted:['preparing','cancelled'],
  preparing:['ready','cancelled'],ready:['out','cancelled'],out:['delivered','cancelled']
};
export async function adminState(ctx,url) {
  const {db,user}=ctx;
  const owner=user.role==='owner';
  const [settings,page,users,photos,audit]=await Promise.all([
    config(ctx),listPage(ctx,url.searchParams.get('before')),
    user.role==='courier'?[user]:rows(db,'SELECT email,role FROM staff'+(owner?'':" WHERE role IN ('owner','courier')")+' ORDER BY email'),
    owner?rows(db,'SELECT url FROM media ORDER BY createdAt DESC'):[],
    owner?rows(db,'SELECT at,actor,action,orderId,reason,status FROM events ORDER BY serial DESC LIMIT 200'):[]
  ]);
  return {...settings,...page,preorders:!!ctx.hooks.preorders,...(owner&&!settings.test?{missing:missingLaunchData(settings.settings)}:{}),devices:Boolean(ctx.hooks.pairedPrincipal),telegram:notificationsEnabled(ctx),user,users,photos:photos.map(p=>p.url),audit};
}

function paymentMethod(method) {
  check(['qr','card','cash'].includes(method));
  return method;
}
export async function changeOrder(ctx,id,input) {
  const {db,user}=ctx, at=ctx.now();
  const owner=user.role==='owner', kitchen=user.role==='kitchen', courier=user.role==='courier';
  const order=orderView(await orderById(ctx,id),ctx);
  const intake=order.snapshot.intake;
  const activeDelivery=order.status==='ready'||order.status==='out';
  if(courier)check(activeDelivery&&order.courier===user.email,403,'FORBIDDEN');
  changed(order.version===input.version);
  const {action}=input;
  const writes=[];
  const need=ok=>check(ok,403,'FORBIDDEN');
  const requiredReason=()=>clean(input.reason,180,2);
  let reason='', template=null, copy=false;
  switch(action) {
    case 'status': {
      const dest=input.status;
      check(transitions[order.status]?.includes(dest),409,'CONFLICT');
      if(['out','delivered'].includes(dest)) {
        need(owner||courier);
        check(order.courier,409,'CONFLICT');
        if(dest==='delivered') {
          check(order.paidAt!==null,409,'CONFLICT');
          order.deliveredAt=order.closedAt=at;
        }
      } else {
        need(owner||kitchen);
        if(['rejected','cancelled'].includes(dest)) {
          check(order.paidAt===null||order.total===order.refunded,409,'CONFLICT');
          if(order.status==='out')need(owner);
          order.closedAt=at;
          reason=requiredReason();
        } else {
          if(input.eta!==undefined)order.eta=clean(input.eta,80);
          if(dest==='accepted')order.acceptedAt=at;
          if(dest==='accepted'&&!intake){
            order.acceptedAt=at;
            // Freeze the customer document once. Keep contact details only in contacts.
            const copy={id,lang:order.lang,acceptedAt:at,eta:order.eta,
              lines:order.lines.map(p=>({name:p.text[order.lang].name,price:p.price,qty:p.qty})),
              subtotal:order.subtotal,delivery:order.delivery,total:order.total,method:order.method,
              termsVersion:order.termsVersion,terms:order.terms,agreedAt:order.agreedAt,
              agreement:order.snapshot.agreement,business:order.snapshot.business};
            writes.push(stmt(db,"UPDATE orders SET snapshot=json_set(snapshot,'$.confirmation',json(?)) WHERE id=? AND acceptedAt=? AND json_type(snapshot,'$.confirmation') IS NULL",JSON.stringify(copy),id,at));
          }
        }
      }
      order.status=dest;
      break;
    }
    case 'assign': {
      need(owner||kitchen);
      check(order.status==='ready'||(owner&&order.status==='out'),409,'CONFLICT');
      const email=normalizeEmail(input.courier);
      const member=await first(db,'SELECT role FROM staff WHERE email=?',email);
      check(['courier','owner'].includes(member?.role));
      order.courier=email;
      reason=email;
      break;
    }
    case 'pay': {
      need(owner||courier);
      check(activeDelivery && order.paidAt===null,409,'CONFLICT');
      const method=paymentMethod(input.method);
      writes.push(stmt(db,"INSERT INTO payments(orderId,kind,amount,method,at) VALUES(?,'payment',?,?,?)",
        id,order.total,method,at));
      reason=method;
      break;
    }
    case 'correct': {
      need(owner);
      check(order.paidAt!==null&&order.paidMethod!==input.method,409,'CONFLICT');
      const method=paymentMethod(input.method);
      reason=order.paidMethod+' → '+method+' · '+requiredReason();
      writes.push(stmt(db,"UPDATE payments SET method=? WHERE orderId=? AND kind='payment'",method,id));
      break;
    }
    case 'refund': {
      need(owner);
      check(order.paidAt!==null&&integer(input.amount,1,order.total-order.refunded),409,'CONFLICT');
      reason=requiredReason();
      writes.push(stmt(db,"INSERT INTO payments(orderId,kind,amount,method,at) VALUES(?,'refund',?,?,?)",
        id,input.amount,paymentMethod(input.method||order.paidMethod),at));
      break;
    }
    case 'print': {
      template=input.template;
      check(['kitchen','courier'].includes(template));
      if(template==='kitchen')need(owner||kitchen);
      if(template==='courier')need((owner||courier)&&activeDelivery&&order.courier&&order.address);
      copy=order.prints[template]>0;
      break;
    }
    case 'retry': {
      need(owner);
      check(!intake&&notificationsEnabled(ctx)&&['failed','review'].includes(order.notification),409,'CONFLICT');
      reason=requiredReason();
      writes.push(stmt(db,"UPDATE notifications SET state='pending',nextAt=? WHERE orderId=?",at,id));
      break;
    }
    case 'contact': {
      need(owner);
      reason=requiredReason();
      check(order.address&&order.closedAt===null,409,'CONFLICT');
      const data=normalizeContact(input);
      const sameAddress=data.address===order.address&&data.point.every((v,i)=>v===order.point[i]);
      const address=sameAddress?{address:order.address,point:order.point}:await checkAddress(ctx,data);
      if(intake)writes.push(stmt(db,"UPDATE preorder_details SET payload=? WHERE pid=? AND expires>?",JSON.stringify({...data,extra:encodeNotes(data.extra,order),address:address.address,lat:address.point[0],lng:address.point[1],method:order.method}),intake,at));
      else writes.push(stmt(db,'UPDATE contacts SET name=?,phone=?,address=?,lat=?,lng=?,extra=? WHERE orderId=?',
        data.name,data.phone,address.address,...address.point,encodeNotes(data.extra,order),id));
      break;
    }
    case 'export': {
      need(owner);
      check(input.identityChecked===true && order.address,409,'CONFLICT');
      reason='Identity checked';
      break;
    }
    case 'redact': {
      need(owner);
      reason=requiredReason();
      check(order.address&&order.closedAt!==null,409,'CONFLICT');
      writes.push(intake?stmt(db,'DELETE FROM preorder_details WHERE pid=?',intake):stmt(db,'DELETE FROM contacts WHERE orderId=?',id));
      break;
    }
    default: check(false);
  }

  try {
    // CHECK(version>0) forces a full rollback when another device won the race.
    await db.batch([
      stmt(db,`UPDATE orders SET status=?,courier=?,eta=?,updatedAt=?,acceptedAt=?,deliveredAt=?,closedAt=?,
         version=CASE WHEN version=? THEN version+1 ELSE 0 END WHERE id=?`,
         order.status,order.courier,order.eta,at,order.acceptedAt,order.deliveredAt,order.closedAt,input.version,id),
      ...writes,event(db,at,user.email,action,id,order.status,reason,template)
    ]);
  } catch(err) {
    changed((await orderById(ctx,id)).version===input.version);
    throw err;
  }
  if(action==='retry')ctx.defer(notify(ctx,id));
  const saved=orderView(await orderById(ctx,id),ctx);
  if(action==='export'){
    const {events,courier,notification,prints,...customer}=saved;
    return {customer};
  }
  if(action==='print'&&template==='kitchen') {
    for(const key of ['name','phone','address','point','extra','cashTender'])delete saved[key];
  }
  return {order:saved,copy};
}
