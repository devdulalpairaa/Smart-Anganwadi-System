import 'dotenv/config';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { User, Center, Child, Attendance, Meal, Growth, Activity, Fund, AcademicProgress } from './models.js';

const sampleSchools = [
  ['Centre 1', 'North Block', 'Rampur', 'C-01'], ['Centre 2', 'North Block', 'Lakshmipur', 'C-02'],
  ['Centre 3', 'East Block', 'Basantpur', 'C-03'], ['Centre 4', 'East Block', 'Kalyanpur', 'C-04'],
  ['Centre 5', 'South Block', 'Shivnagar', 'C-05'], ['Centre 6', 'South Block', 'Madhopur', 'C-06'],
  ['Centre 7', 'West Block', 'Chandpur', 'C-07'], ['Centre 8', 'West Block', 'Gopalganj', 'C-08'],
  ['Centre 9', 'Central Block', 'Sundarpur', 'C-09'], ['Centre 10', 'Central Block', 'Devipur', 'C-10'],
];
const legacySchoolNames = ['Green Valley Anganwadi','Sunrise Child Centre','Little Steps Anganwadi','Saraswati Child Centre','Rainbow Anganwadi','Asha Child Centre','Nayi Disha Anganwadi','Udaan Child Centre','Lotus Anganwadi','Peepal Child Centre'];
const firstNames = ['Aarav','Anaya','Vivaan','Diya','Aditya','Isha','Arjun','Meera','Kabir','Saanvi','Rohan','Aditi','Ishaan','Kavya','Reyansh','Tara','Krishna','Myra','Dev','Nisha'];
const lastNames = ['Sharma','Singh','Kumari','Patel','Yadav','Devi','Gupta','Verma','Das','Rao'];
const today = new Date(); today.setHours(0,0,0,0);
const randomFrom = list => list[Math.floor(Math.random()*list.length)];

async function seed() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is not configured.');
  await mongoose.connect(process.env.MONGODB_URI);
  const alreadySeeded = await Center.exists({ $or: [{ centerId: 'C-01' }, { centerId: 'GV-01' }, { name: 'Green Valley Anganwadi' }] });
  if (alreadySeeded) {
    const centers=[];
    for(let i=0;i<sampleSchools.length;i++){
      const [name,,,code]=sampleSchools[i];
      const center=await Center.findOneAndUpdate({$or:[{centerId:code},{centerId:['GV-01','SC-02','LS-03','SCC-04','RA-05','ACC-06','NDA-07','UCC-08','LA-09','PCC-10'][i]},{name:legacySchoolNames[i]}]},{$set:{name,centerId:code,status:'active'}},{new:true});
      if(center){centers.push(center);const children=await Child.find({center:center._id}).sort('_id');const keep=children.slice(0,70);const keepIds=new Set(keep.map(child=>String(child._id)));await Child.updateMany({_id:{$in:keep.map(child=>child._id)}},{$set:{active:true}});await Child.updateMany({_id:{$in:children.slice(70).map(child=>child._id)}},{$set:{active:false}});await Attendance.updateMany({center:center._id},{$pull:{records:{child:{$nin:[...keepIds].map(id=>new mongoose.Types.ObjectId(id))}}}});}
    }
    await Center.updateMany({_id:{$nin:centers.map(center=>center._id)}},{$set:{status:'inactive'}});
    const reportingCenters=await Center.find({status:'active'});
    await normalizeSeedGenders(centers);
    await addAttendanceHistory(centers);
    await addFundHistory(reportingCenters);
    await addAcademicHistory(reportingCenters);
    await addRecentActivities(reportingCenters);
    console.log('Updated sample schools to Centre 1–10 with 70 active students each. Extra centers were deactivated.');
    return;
  }
  const passwordHash = await bcrypt.hash('SamplePass123!', 10);
  const centers = await Center.insertMany(sampleSchools.map(([name, block, village, centerId]) => ({
    name, centerId, village, block,
    district: 'Demo District', state: 'Uttar Pradesh', status: 'active',
  })));
  const workers = [];
  const supervisors = [];
  for (let schoolIndex=0; schoolIndex<centers.length; schoolIndex++) {
    const center = centers[schoolIndex];
    const workerCount = schoolIndex < 4 ? 16 : 15;
    for (let workerIndex=0; workerIndex<workerCount; workerIndex++) {
      workers.push({ name: `Worker ${schoolIndex+1}-${workerIndex+1}`, email: `sample.worker.${schoolIndex+1}.${workerIndex+1}@anganwadi.demo`, role: 'worker', centers: [center._id], passwordHash });
    }
    for (let supervisorIndex=0; supervisorIndex<2; supervisorIndex++) {
      supervisors.push({ name: `Supervisor ${schoolIndex+1}-${supervisorIndex+1}`, email: `sample.supervisor.${schoolIndex+1}.${supervisorIndex+1}@anganwadi.demo`, role: 'supervisor', centers: [center._id], passwordHash });
    }
  }
  const createdWorkers = await User.insertMany(workers);
  await User.insertMany(supervisors);
  for (const center of centers) {
    center.worker = createdWorkers.find(worker => String(worker.centers[0]) === String(center._id))?._id;
    await center.save();
  }
  const children = [];
  centers.forEach((center, schoolIndex) => {
    for (let childIndex=0;childIndex<70;childIndex++) {
      const ageDays = 240 + ((schoolIndex*70+childIndex)*17 % 1800);
      const dateOfBirth = new Date(today); dateOfBirth.setDate(dateOfBirth.getDate()-ageDays);
      children.push({
        name: `${randomFrom(firstNames)} ${randomFrom(lastNames)}`, dateOfBirth,
        gender: Math.random()<0.51?'female':'male', guardianName: `${randomFrom(firstNames)} ${randomFrom(lastNames)}`,
        guardianPhone: `98${String((schoolIndex*70+childIndex)%100000000).padStart(8,'0')}`,
        address: `${sampleSchools[schoolIndex][2]}, Demo District`, center: center._id,
      });
    }
  });
  const createdChildren = await Child.insertMany(children);
  await normalizeSeedGenders(centers);
  const attendance = centers.map((center, schoolIndex) => {
    const schoolChildren = createdChildren.slice(schoolIndex*70,(schoolIndex+1)*70);
    return { center: center._id, date: today, records: schoolChildren.map((child,index) => ({ child: child._id, status: index < 120+schoolIndex*3 ? 'present' : 'absent' })) };
  });
  await Attendance.insertMany(attendance);
  await addAttendanceHistory(centers);
  const reportingCenters=await Center.find({status:'active'});
  await addFundHistory(reportingCenters);
  await addAcademicHistory(reportingCenters);
  await addRecentActivities(reportingCenters);
  await Meal.insertMany(centers.map((center,index)=>({ center:center._id, date:today, type:'lunch', plannedQuantity:70, distributedQuantity:60+index, childrenServed:55+index, remarks:'Sample daily meal record' })));
  await Growth.insertMany(centers.map((center,index)=>({ child:createdChildren[index*70], center:center._id, date:new Date(today.getFullYear(),today.getMonth(),Math.max(1,today.getDate()-index)), heightCm:84+index, weightKg:10.5+index*.2 })));
  await Activity.insertMany([
    { center:centers[0]._id, date:new Date(today.getTime()+86400000), title:'Nutrition and wellbeing day', description:'Group activity about healthy food and handwashing.', category:'health', participants:32 },
    { center:centers[3]._id, date:new Date(today.getTime()+3*86400000), title:'Storytelling circle', description:'Children share a story and practice listening.', category:'educational', participants:28 },
    { center:centers[6]._id, date:new Date(today.getTime()+6*86400000), title:'Outdoor play morning', description:'Movement games and cooperative play.', category:'physical', participants:35 },
  ]);
  console.log('Added 10 sample schools, 700 children, 154 workers, 20 supervisors, attendance, meal, growth, and activity records.');
  console.log('Demo account password: SamplePass123!');
}

async function normalizeSeedGenders(centers){
  const updates=[];for(let schoolIndex=0;schoolIndex<centers.length;schoolIndex++){const children=await Child.find({center:centers[schoolIndex]._id,active:true}).select('_id').sort('_id');const girlsCount=Math.floor(children.length/2);children.forEach((child,index)=>updates.push({updateOne:{filter:{_id:child._id},update:{$set:{gender:index<girlsCount?'female':'male'}}}}));}
  if(updates.length)await Child.bulkWrite(updates);
}

async function addFundHistory(centers){
  const now=new Date();const pending=[];for(let centerIndex=0;centerIndex<centers.length;centerIndex++){const center=centers[centerIndex];for(let monthOffset=7;monthOffset>=0;monthOffset--){const date=new Date(now.getFullYear(),now.getMonth()-monthOffset,15);if(!await Fund.exists({center:center._id,date:{$gte:new Date(date.getFullYear(),date.getMonth(),1),$lt:new Date(date.getFullYear(),date.getMonth()+1,1)}})){const received=18000+centerIndex*750+(7-monthOffset)*450;pending.push({center:center._id,date,received,spent:Math.round(received*(.58+((centerIndex+monthOffset)%6)*.035)),label:'Monthly Anganwadi grant'});}}}if(pending.length)await Fund.insertMany(pending);
}

async function addAcademicHistory(centers){
  const current=new Date().getFullYear();for(let index=0;index<centers.length;index++){const center=centers[index];const enrolled=await Child.countDocuments({center:center._id,active:true});for(let offset=3;offset>=0;offset--){const year=current-offset;const progressPercent=Math.min(96,57+(3-offset)*8+(index%5));const milestonesMet=Math.round(enrolled*progressPercent/100);await AcademicProgress.updateOne({center:center._id,year},{$set:{enrolled,milestonesMet,progressPercent}},{upsert:true});}}
}

async function addRecentActivities(centers){
  const today=new Date();today.setHours(0,0,0,0);const monday=new Date(today);monday.setDate(monday.getDate()-((monday.getDay()+6)%7));const examples=[['Learning through stories','Children practiced listening and language skills.','educational'],['Nutrition and wellbeing circle','Children explored healthy food and handwashing.','health'],['Outdoor movement session','Children practiced balance and cooperative play.','physical'],['Creative activity hour','Children worked together on a group art activity.','creative']];const pending=[];
  for(let schoolIndex=0;schoolIndex<centers.length;schoolIndex++){const center=centers[schoolIndex];for(let week=0;week<4;week++){const date=new Date(monday);date.setDate(date.getDate()-week*7);date.setHours(10,0,0,0);const [title,description,category]=examples[(schoolIndex+week)%examples.length];if(!await Activity.exists({center:center._id,date,title}))pending.push({center:center._id,date,title,description,category,participants:20+((schoolIndex*3+week*5)%19),remarks:'Seeded recent school activity'});}}
  if(pending.length)await Activity.insertMany(pending);
}

async function addAttendanceHistory(centers){
  const today=new Date();today.setHours(0,0,0,0);const start=new Date(today);start.setDate(start.getDate()-55);const pending=[];
  for(let schoolIndex=0;schoolIndex<centers.length;schoolIndex++){
    const center=centers[schoolIndex];const schoolChildren=await Child.find({center:center._id,active:true}).select('_id').sort('_id').limit(70);if(!schoolChildren.length)continue;
    const existing=await Attendance.find({center:center._id,date:{$gte:start,$lt:new Date(today.getTime()+86400000)}}).select('date');const have=new Set(existing.map(row=>new Date(row.date).toISOString().slice(0,10)));
    for(let dayIndex=0;dayIndex<56;dayIndex++){
      const date=new Date(start);date.setDate(start.getDate()+dayIndex);if(date.getDay()===0||date.getDay()===6)continue;
      const key=date.toISOString().slice(0,10);if(have.has(key))continue;
      const presentRate=0.6+((schoolIndex*7+dayIndex*3)%29)/100;const presentCount=Math.round(schoolChildren.length*presentRate);
      pending.push({center:center._id,date,records:schoolChildren.map((child,index)=>({child:child._id,status:index<presentCount?'present':'absent'}))});
    }
  }
  if(pending.length)await Attendance.insertMany(pending);
}

seed().catch(error=>{console.error('Sample data seeding failed:',error.message);process.exitCode=1;}).finally(()=>mongoose.disconnect());
