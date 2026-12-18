// Run with FIRESTORE_EMULATOR_HOST set to a loopback Firestore emulator.
const {initializeTestEnvironment,assertSucceeds,assertFails}=require('@firebase/rules-unit-testing');
const {doc,setDoc,updateDoc,getDoc,deleteDoc,collection,getDocs,query,where,serverTimestamp}=require('firebase/firestore');
const fs=require('node:fs');
const host=process.env.FIRESTORE_EMULATOR_HOST;
if(!/^127\.0\.0\.1:\d+$/.test(host))throw Error('Local emulator required');
const fragment=fs.readFileSync(require.resolve('../firestore-sharing.rules.fragment'),'utf8');
const timeout=setTimeout(()=>process.exit(2),10000);
(async()=>{
    const env=await initializeTestEnvironment({projectId:'demo-chytayko',firestore:{rules:
        "rules_version = '2'; service cloud.firestore { match /databases/{database}/documents {"+fragment+"}}" }});
    try{
        const [owner,guest,other]=['owner','guest','other'].map(uid=>env.authenticatedContext(uid).firestore());
        const anon=env.unauthenticatedContext().firestore();
        const path='readingPairs/'+require('crypto').randomBytes(24).toString('hex');
        const shelf=db=>doc(db,path),item=db=>doc(db,path+'/items/a');
        const valid={sender:'owner',kind:'pick',title:'Книга',author:'Автор',created:serverTimestamp()};
        await assertSucceeds(setDoc(shelf(owner),{owner:'owner',name:'Удвох',guest:null,closed:false,created:serverTimestamp()}));
        await assertFails(getDoc(shelf(guest)));
        await assertFails(setDoc(item(owner),valid));
        await assertFails(updateDoc(shelf(anon),{guest:'guest'}));
        await assertFails(updateDoc(shelf(guest),{guest:'guest',owner:'guest'}));
        await assertSucceeds(updateDoc(shelf(guest),{guest:'guest'}));
        await assertFails(updateDoc(shelf(other),{guest:'other'}));
        await assertSucceeds(getDocs(query(collection(guest,'readingPairs'),where('guest','==','guest'))));
        await assertSucceeds(getDocs(query(collection(owner,'readingPairs'),where('owner','==','owner'))));
        await assertFails(getDocs(collection(other,'readingPairs')));
        await assertFails(setDoc(item(owner),{...valid,review:'private'}));
        await assertFails(setDoc(item(guest),valid));
        await assertSucceeds(setDoc(item(owner),valid));
        await assertSucceeds(getDoc(item(guest)));
        await assertFails(deleteDoc(item(guest)));
        await assertFails(getDoc(item(other)));
        await assertFails(getDoc(item(anon)));
        await assertSucceeds(updateDoc(shelf(guest),{closed:true}));
        await assertFails(getDoc(item(owner)));
        await assertFails(updateDoc(shelf(owner),{closed:false}));
        console.log('Private sharing rules passed');
    }finally{await env.cleanup();clearTimeout(timeout);}
})().catch(error=>{console.error(error);process.exitCode=1});
