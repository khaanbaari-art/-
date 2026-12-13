import React, { useEffect, useMemo, useState } from 'react';
import { Alert, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, SafeAreaView, ScrollView, Share, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native';
import * as SQLite from 'expo-sqlite';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import moment from 'moment-jalaali';

const dbPromise = SQLite.openDatabaseAsync('parking-hisab.db');
const fmt = n => Math.round(Number(n || 0)).toLocaleString('fa-IR');
const today = () => moment().format('jYYYY/jMM/jDD');
const TYPES = [{key:'income',label:'درآمد',color:'#16845b'},{key:'expense',label:'مصارف',color:'#d65a50'},{key:'transfer_out',label:'پرداخت به صرافی',color:'#3478c8'},{key:'transfer_in',label:'دریافت از صرافی',color:'#8b63c7'}];
const DEFAULT_CATEGORIES = ['کرایه پارکینگ','حق‌الورود','خدمات','سایر'];

export default function App() {
  const [db,setDb] = useState(null);
  const [ready,setReady] = useState(false);
  const [tab,setTab] = useState('home');
  const [records,setRecords] = useState([]);
  const [categories,setCategories] = useState(DEFAULT_CATEGORIES);
  const [modal,setModal] = useState(false);
  const [kind,setKind] = useState('income');
  const [date,setDate] = useState(today());
  const [amount,setAmount] = useState('');
  const [category,setCategory] = useState(DEFAULT_CATEGORIES[0]);
  const [note,setNote] = useState('');
  const [search,setSearch] = useState('');
  const [editing,setEditing] = useState(null);
  const [catModal,setCatModal] = useState(false);
  const [catName,setCatName] = useState('');
  const [catEditing,setCatEditing] = useState(null);
  const [period,setPeriod] = useState('all');
  const [reportFrom,setReportFrom] = useState('');
  const [reportTo,setReportTo] = useState('');

  useEffect(() => {
    let live = true;
    (async()=>{
      try {
        const d = await dbPromise;
        await d.execAsync(`
          PRAGMA journal_mode = WAL;
          CREATE TABLE IF NOT EXISTS transactions (id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, date TEXT NOT NULL, category TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount > 0), note TEXT DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP);
          CREATE TABLE IF NOT EXISTS categories (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE);
        `);
        const rows = await d.getAllAsync('SELECT * FROM transactions ORDER BY date DESC, id DESC');
        const cats = await d.getAllAsync('SELECT name FROM categories ORDER BY name');
        if(live){setDb(d);setRecords(rows);if(cats.length)setCategories(cats.map(x=>x.name));setReady(true);}
      } catch(e){Alert.alert('خطا در راه‌اندازی',String(e));}
    })();
    return ()=>{live=false;};
  },[]);

  const totals = useMemo(()=>{
    let income=0,expense=0,out=0,inn=0;
    records.forEach(r=>{const a=Number(r.amount);if(r.type==='income')income+=a;else if(r.type==='expense')expense+=a;else if(r.type==='transfer_out')out+=a;else if(r.type==='transfer_in')inn+=a;});
    return {income,expense,out,inn,profit:income-expense,cash:income-expense-out+inn,exchange:out-inn,total:income-expense};
  },[records]);

  const reload = async()=>{if(!db)return;setRecords(await db.getAllAsync('SELECT * FROM transactions ORDER BY date DESC, id DESC'));const c=await db.getAllAsync('SELECT name FROM categories ORDER BY name');if(c.length)setCategories(c.map(x=>x.name));};
  const reportRecords = useMemo(()=>records.filter(r=>{
    if(period==='day') return r.date===today();
    if(period==='month') return r.date.slice(0,7)===today().slice(0,7);
    if(period==='year') return r.date.slice(0,4)===today().slice(0,4);
    if(period==='range') return (!reportFrom||r.date>=reportFrom)&&(!reportTo||r.date<=reportTo);
    if(period==='week') return moment(r.date,'jYYYY/jMM/jDD').isSame(moment(),'week');
    return true;
  }),[records,period,reportFrom,reportTo]);
  const reportTotals = useMemo(()=>reportRecords.reduce((a,r)=>{if(r.type==='income')a.income+=r.amount;else if(r.type==='expense')a.expense+=r.amount;else if(r.type==='transfer_out')a.out+=r.amount;else a.inn+=r.amount;return a;},{income:0,expense:0,out:0,inn:0}),[reportRecords]);
  reportTotals.profit=reportTotals.income-reportTotals.expense;
  reportTotals.cash=reportTotals.income-reportTotals.expense-reportTotals.out+reportTotals.inn;
  reportTotals.exchange=reportTotals.out-reportTotals.inn;
  reportTotals.total=reportTotals.cash+reportTotals.exchange;
  const openNew = (type)=>{setEditing(null);setKind(type);setDate(today());setAmount('');setCategory(type==='expense'?'سایر':(categories[0]||'سایر'));setNote('');setModal(true);};
  const save = async()=>{
    const a = Number(String(amount).replace(/[٬,،\s]/g,'').replace(/[۰-۹]/g,d=>'۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
    if(!date.trim()){Alert.alert('تاریخ لازم است','تاریخ معامله را وارد کنید.');return;}
    if(!Number.isFinite(a)||a<=0){Alert.alert('مبلغ نامعتبر','مبلغ باید عددی مثبت و بزرگ‌تر از صفر باشد.');return;}
    if(!category.trim()){Alert.alert('موضوع لازم است','موضوع یا دسته‌بندی را انتخاب کنید.');return;}
    try{
      if(editing) await db.runAsync('UPDATE transactions SET type=?, date=?, category=?, amount=?, note=? WHERE id=?',kind,date.trim(),category.trim(),a,note.trim(),editing.id);
      else await db.runAsync('INSERT INTO transactions (type,date,category,amount,note) VALUES (?,?,?,?,?)',kind,date.trim(),category.trim(),a,note.trim());
      await db.runAsync('INSERT OR IGNORE INTO categories(name) VALUES (?)',category.trim());
      await reload();setModal(false);
    }catch(e){Alert.alert('ذخیره نشد',String(e));}
  };
  const shareRecord = async r=>{try{await Share.share({message:'حسابداری پارکینگ\\nنوع: '+label(r.type)+'\\nموضوع: '+r.category+'\\nتاریخ: '+r.date+'\\nمبلغ: '+fmt(r.amount)+' افغانی\\nتوضیحات: '+(r.note||'ندارد')});}catch(e){Alert.alert('اشتراک‌گذاری ناموفق',String(e));}};
  const editRecord = r=>{setEditing(r);setKind(r.type);setDate(r.date);setAmount(String(r.amount));setCategory(r.category);setNote(r.note||'');setModal(true);};
  const openCategory = (name=null)=>{setCatEditing(name);setCatName(name||'');setCatModal(true);};
  const saveCategory = async()=>{
    const name=catName.trim();if(!name){Alert.alert('نام لازم است','نام دسته‌بندی را وارد کنید.');return;}
    try{
      if(catEditing){await db.runAsync('UPDATE categories SET name=? WHERE name=?',name,catEditing);await db.runAsync('UPDATE transactions SET category=? WHERE category=?',name,catEditing);}
      else await db.runAsync('INSERT OR IGNORE INTO categories(name) VALUES (?)',name);
      await reload();setCatModal(false);
    }catch(e){Alert.alert('ذخیره نشد',String(e));}
  };
  const removeCategory = name=>Alert.alert('حذف دسته‌بندی','دسته‌بندی از فهرست انتخاب حذف شود؟ معاملات قبلی حفظ می‌شوند.',[{text:'انصراف',style:'cancel'},{text:'حذف',style:'destructive',onPress:async()=>{await db.runAsync('DELETE FROM categories WHERE name=?',name);await reload();}}]);
  const deleteRecord = r=>Alert.alert('حذف معامله','این معامله برای همیشه حذف شود؟',[{text:'انصراف',style:'cancel'},{text:'حذف',style:'destructive',onPress:async()=>{await db.runAsync('DELETE FROM transactions WHERE id=?',r.id);await reload();}}]);
  const addCategory = ()=>Alert.prompt ? Alert.prompt('دسته‌بندی تازه','نام دسته‌بندی را بنویسید',async v=>{if(v?.trim()){await db.runAsync('INSERT OR IGNORE INTO categories(name) VALUES (?)',v.trim());await reload();setCategory(v.trim());}}) : Alert.alert('افزودن دسته‌بندی','برای افزودن دسته‌بندی، نام را در فیلد موضوع وارد و معامله را ذخیره کنید.');
  const filtered = records.filter(r=>{
    const q=search.trim().toLowerCase();
    const match=!q||r.category.toLowerCase().includes(q)||(r.note||'').toLowerCase().includes(q)||r.date.includes(q);
    const typeMatch=tab==='incomeList'?r.type==='income':tab==='expenseList'?r.type==='expense':tab==='exchange'?r.type.startsWith('transfer'):true;
    return match&&typeMatch;
  });
  const createBackup = async()=>{
    try{const json=JSON.stringify({app:'Parking Hisab',version:1,createdAt:new Date().toISOString(),transactions:records,categories},null,2);const path=FileSystem.documentDirectory+'parking-hisab-backup-'+moment().format('jYYYYjMMjDD')+'.json';await FileSystem.writeAsStringAsync(path,json);if(await Sharing.isAvailableAsync())await Sharing.shareAsync(path,{mimeType:'application/json',dialogTitle:'پشتیبان حسابداری پارکینگ'});else Alert.alert('ذخیره شد',path);}catch(e){Alert.alert('پشتیبان‌گیری ناموفق',String(e));}
  };
  const restoreBackup = async()=>{
    try {
      const picked = await DocumentPicker.getDocumentAsync({type:'application/json',copyToCacheDirectory:true});
      if(picked.canceled || !picked.assets?.[0]?.uri) return;
      const raw = await FileSystem.readAsStringAsync(picked.assets[0].uri);
      const data = JSON.parse(raw);
      if(!Array.isArray(data.transactions)) throw new Error('ساختار فایل پشتیبان معتبر نیست.');
      Alert.alert('بازیابی پشتیبان','اطلاعات فعلی با اطلاعات فایل پشتیبان جایگزین می‌شود. ادامه می‌دهید؟',[
        {text:'انصراف',style:'cancel'},
        {text:'بازیابی',style:'destructive',onPress:async()=>{
          try {
            await db.withTransactionAsync(async()=>{
              await db.runAsync('DELETE FROM transactions');
              await db.runAsync('DELETE FROM categories');
              for(const r of data.transactions){
                if(!['income','expense','transfer_out','transfer_in'].includes(r.type) || !r.date || !r.category || !(Number(r.amount)>0)) continue;
                await db.runAsync('INSERT INTO transactions(type,date,category,amount,note) VALUES(?,?,?,?,?)',r.type,String(r.date),String(r.category),Math.round(Number(r.amount)),String(r.note||''));
              }
              for(const name of (Array.isArray(data.categories)?data.categories:[])) await db.runAsync('INSERT OR IGNORE INTO categories(name) VALUES (?)',String(name));
            });
            await reload();Alert.alert('موفق','بازیابی اطلاعات انجام شد.');
          } catch(e){Alert.alert('بازیابی ناموفق',String(e));}
        }}
      ]);
    } catch(e){Alert.alert('فایل نامعتبر',String(e));}
  };
  const exportPdf = async()=>{
    try{
      const rows=records.map(r=>'<tr><td>'+r.date+'</td><td>'+label(r.type)+'</td><td>'+esc(r.category)+'</td><td>'+fmt(r.amount)+'</td><td>'+esc(r.note||'')+'</td></tr>').join('');
      const html='<html dir="rtl"><meta charset="utf-8"><style>body{font-family:Arial;padding:24px;color:#1d2b28}h1{text-align:center}table{width:100%;border-collapse:collapse;margin-top:20px}td,th{border:1px solid #ccd5d1;padding:8px;text-align:right}th{background:#eaf2ee}.sum{display:flex;gap:20px;flex-wrap:wrap;margin-top:18px}</style><h1>بسم الله الرحمن الرحیم</h1><h2>گزارش حسابداری پارکینگ</h2><p>تاریخ گزارش: '+today()+'</p><div class="sum"><b>مجموع درآمد: '+fmt(totals.income)+'</b><b>مجموع مصارف: '+fmt(totals.expense)+'</b><b>فایده خالص: '+fmt(totals.profit)+'</b><b>صندوق: '+fmt(totals.cash)+'</b><b>نزد صرافی: '+fmt(totals.exchange)+'</b></div><table><thead><tr><th>تاریخ</th><th>نوع</th><th>موضوع</th><th>مبلغ (AFN)</th><th>توضیحات</th></tr></thead><tbody>'+rows+'</tbody></table></html>';
      const file=await Print.printToFileAsync({html});if(await Sharing.isAvailableAsync())await Sharing.shareAsync(file.uri,{mimeType:'application/pdf',dialogTitle:'گزارش پارکینگ'});else Alert.alert('PDF آماده شد',file.uri);
    }catch(e){Alert.alert('ساخت PDF ناموفق',String(e));}
  };

  if(!ready)return <SafeAreaView style={s.center}><Text style={s.brand}>حسابداری پارکینگ</Text><Text style={s.muted}>در حال آماده‌سازی اطلاعات…</Text></SafeAreaView>;
  return <SafeAreaView style={s.safe}>
    <StatusBar backgroundColor="#f3f7f5" barStyle="dark-content"/>
    <View style={s.header}><Text style={s.bism}>بسم الله الرحمن الرحیم</Text><View style={s.hero}><View><Text style={s.title}>حسابداری پارکینگ</Text><Text style={s.subtitle}>مدیریت هوشمند درآمد و مصارف</Text><Text style={s.date}>{today()}</Text></View><Text style={s.vehicle}>🚛 🚚</Text></View></View>
    {tab==='home'?<ScrollView contentContainerStyle={s.page}>
      <View style={s.balanceRow}><Balance title="صندوق نقدی" amount={totals.cash} icon="💵"/><Balance title="موجودی نزد صرافی" amount={totals.exchange} icon="🏦"/></View>
      <View style={s.stats}><Stat title="مجموع درآمد" value={totals.income} color="#16845b"/><Stat title="مجموع مصارف" value={totals.expense} color="#d65a50"/><Stat title="فایده خالص" value={totals.profit} color="#2769b1"/></View>
      <Text style={s.section}>ثبت سریع معاملات</Text>
      <View style={s.actions}>{TYPES.map(t=><Pressable key={t.key} style={[s.action,{borderColor:t.color}]} onPress={()=>openNew(t.key)}><Text style={[s.actionPlus,{color:t.color}]}>＋</Text><Text style={s.actionText}>{t.label}</Text></Pressable>)}</View>
      <Text style={s.section}>آخرین معاملات</Text>
      {records.slice(0,5).map(r=><RecordRow key={r.id} item={r} onPress={()=>editRecord(r)} onShare={()=>shareRecord(r)}/>)}
      {!records.length&&<Empty/>}
      <View style={s.actions}><Pressable style={s.secondary} onPress={createBackup}><Text style={s.secondaryText}>پشتیبان‌گیری</Text></Pressable><Pressable style={s.secondary} onPress={exportPdf}><Text style={s.secondaryText}>گزارش PDF</Text></Pressable></View><Pressable style={s.secondary} onPress={restoreBackup}><Text style={s.secondaryText}>بازیابی از فایل پشتیبان</Text></Pressable><Pressable style={s.secondary} onPress={()=>openCategory()}><Text style={s.secondaryText}>مدیریت دسته‌بندی‌ها</Text></Pressable>
    </ScrollView>:tab==='reports'?<ScrollView contentContainerStyle={s.page}>
      <Text style={s.section}>گزارش کل حساب</Text><View style={s.chips}>{[{key:'all',label:'همه'},{key:'day',label:'روزانه'},{key:'week',label:'هفتگی'},{key:'month',label:'ماهانه'},{key:'year',label:'سالانه'},{key:'range',label:'بازه دلخواه'}].map(p=><Pressable key={p.key} onPress={()=>setPeriod(p.key)} style={[s.chip,period===p.key&&s.chipSelected]}><Text style={[s.chipText,period===p.key&&{color:'#fff'}]}>{p.label}</Text></Pressable>)}</View>{period==='range'&&<View style={s.chips}><TextInput style={[s.input,{flex:1,minWidth:130}]} value={reportFrom} onChangeText={setReportFrom} placeholder="از تاریخ: ۱۴۰۵/۰۱/۰۱"/><TextInput style={[s.input,{flex:1,minWidth:130}]} value={reportTo} onChangeText={setReportTo} placeholder="تا تاریخ: ۱۴۰۵/۱۲/۲۹"/></View>}<View style={s.reportCard}><ReportLine title="مجموع درآمد" value={reportTotals.income}/><ReportLine title="مجموع مصارف" value={reportTotals.expense}/><ReportLine title="فایده خالص" value={reportTotals.profit}/><ReportLine title="پرداخت به صرافی" value={reportTotals.out}/><ReportLine title="دریافت از صرافی" value={reportTotals.inn}/><ReportLine title="صندوق نقدی" value={reportTotals.cash}/><ReportLine title="موجودی نزد صرافی" value={reportTotals.exchange}/><ReportLine title="موجودی کل" value={reportTotals.total}/></View>
      <Text style={s.section}>گزارش دسته‌بندی درآمد و مصارف</Text>{[...new Set(reportRecords.filter(r=>r.type==='income'||r.type==='expense').map(r=>r.category))].map(c=>{const inc=reportRecords.filter(r=>r.category===c&&r.type==='income').reduce((a,r)=>a+r.amount,0);const exp=reportRecords.filter(r=>r.category===c&&r.type==='expense').reduce((a,r)=>a+r.amount,0);return <View key={c} style={s.reportCard}><Text style={s.rowTitle}>{c}</Text><ReportLine title="درآمد" value={inc}/><ReportLine title="مصارف" value={exp}/></View>;})}
      <Pressable style={s.primary} onPress={exportPdf}><Text style={s.primaryText}>تهیه گزارش PDF</Text></Pressable><Pressable style={s.secondary} onPress={createBackup}><Text style={s.secondaryText}>ساخت فایل پشتیبان</Text></Pressable><Pressable style={s.secondary} onPress={restoreBackup}><Text style={s.secondaryText}>بازیابی از فایل پشتیبان</Text></Pressable>
    </ScrollView>:<View style={s.page}>
      <Text style={s.section}>{tab==='incomeList'?'فهرست درآمدها':tab==='expenseList'?'فهرست مصارف':tab==='exchange'?'معاملات صرافی':'تمام معاملات'}</Text>
      <TextInput style={s.search} value={search} onChangeText={setSearch} placeholder="جستجو در تاریخ، موضوع و توضیحات…" placeholderTextColor="#8b9993"/>
      <Text style={s.summary}>تعداد: {fmt(filtered.length)}   |   مجموع: {fmt(filtered.reduce((a,r)=>a+r.amount,0))} افغانی</Text>
      <FlatList data={filtered} keyExtractor={r=>String(r.id)} renderItem={({item})=><RecordRow item={item} onPress={()=>editRecord(item)} onLongPress={()=>deleteRecord(item)} onShare={()=>shareRecord(item)}/>} ListEmptyComponent={<Empty/>} contentContainerStyle={{paddingBottom:30}}/>
      <Text style={s.hint}>برای ویرایش یک معامله را لمس کنید؛ برای حذف آن را نگه دارید.</Text>
    </View>}
    <View style={s.nav}>{[{key:'home',icon:'⌂',name:'اصلی'},{key:'incomeList',icon:'↗',name:'درآمد'},{key:'expenseList',icon:'↘',name:'مصارف'},{key:'exchange',icon:'⇄',name:'صرافی'},{key:'allList',icon:'☷',name:'همه'},{key:'reports',icon:'▤',name:'گزارش'}].map(n=><Pressable key={n.key} onPress={()=>{setTab(n.key);setSearch('');}} style={s.navItem}><Text style={[s.navIcon,tab===n.key&&s.navActive]}>{n.icon}</Text><Text style={[s.navText,tab===n.key&&s.navActive]}>{n.name}</Text></Pressable>)}</View>
    <Modal visible={catModal} animationType="slide" transparent onRequestClose={()=>setCatModal(false)}><View style={s.modalWrap}><View style={s.modal}><View style={s.modalHead}><Text style={s.modalTitle}>مدیریت دسته‌بندی‌ها</Text><Pressable onPress={()=>setCatModal(false)}><Text style={s.close}>✕</Text></Pressable></View><TextInput style={s.input} value={catName} onChangeText={setCatName} placeholder="نام دسته‌بندی جدید یا ویرایش"/><Pressable style={s.primary} onPress={saveCategory}><Text style={s.primaryText}>{catEditing?'ذخیره تغییر':'افزودن دسته‌بندی'}</Text></Pressable>{categories.map(name=><View key={name} style={s.record}><Text style={[s.rowTitle,{flex:1}]}>{name}</Text><Pressable onPress={()=>openCategory(name)}><Text style={{color:'#286bb0',fontWeight:'800',padding:8}}>ویرایش</Text></Pressable><Pressable onPress={()=>removeCategory(name)}><Text style={{color:'#c64d43',fontWeight:'800',padding:8}}>حذف</Text></Pressable></View>)}</View></View></Modal><Modal visible={modal} animationType="slide" transparent onRequestClose={()=>setModal(false)}>
      <KeyboardAvoidingView style={s.modalWrap} behavior={Platform.OS==='ios'?'padding':undefined}><View style={s.modal}>
        <View style={s.modalHead}><Text style={s.modalTitle}>{editing?'ویرایش معامله':'ثبت معامله جدید'}</Text><Pressable onPress={()=>setModal(false)}><Text style={s.close}>✕</Text></Pressable></View>
        <ScrollView keyboardShouldPersistTaps="handled">
          <Text style={s.label}>نوع معامله</Text><View style={s.chips}>{TYPES.map(t=><Pressable key={t.key} onPress={()=>setKind(t.key)} style={[s.chip,kind===t.key&&{backgroundColor:t.color,borderColor:t.color}]}><Text style={[s.chipText,kind===t.key&&{color:'#fff'}]}>{t.label}</Text></Pressable>)}</View>
          <Text style={s.label}>تاریخ شمسی</Text><TextInput style={s.input} value={date} onChangeText={setDate} placeholder="۱۴۰۵/۰۱/۰۱" />
          <Text style={s.label}>مبلغ (افغانی)</Text><TextInput style={s.input} value={amount} onChangeText={setAmount} keyboardType="numeric" placeholder="مبلغ را وارد کنید"/>
          <Text style={s.label}>موضوع / دسته‌بندی</Text><View style={s.chips}>{(kind==='expense'?categories:kind==='income'?categories:['انتقال به صرافی','دریافت از صرافی']).map(c=><Pressable key={c} onPress={()=>setCategory(c)} style={[s.chip,category===c&&s.chipSelected]}><Text style={[s.chipText,category===c&&{color:'#fff'}]}>{c}</Text></Pressable>)}</View>
          <TextInput style={s.input} value={category} onChangeText={setCategory} placeholder="نام موضوع یا دسته‌بندی"/>
          <Text style={s.label}>توضیحات (اختیاری)</Text><TextInput style={[s.input,{height:82,textAlignVertical:'top'}]} value={note} onChangeText={setNote} multiline placeholder="توضیحات معامله…"/>
          <Pressable style={s.primary} onPress={save}><Text style={s.primaryText}>{editing?'ذخیره تغییرات':'ثبت معامله'}</Text></Pressable>
          {editing&&<Pressable style={s.deleteBtn} onPress={()=>{setModal(false);deleteRecord(editing);}}><Text style={s.deleteText}>حذف این معامله</Text></Pressable>}
        </ScrollView>
      </View></KeyboardAvoidingView>
    </Modal>
  </SafeAreaView>;
}

function label(type){return TYPES.find(t=>t.key===type)?.label||type;}
function esc(v){return String(v).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));}
function Balance({title,amount,icon}){return <View style={s.balance}><Text style={s.balanceIcon}>{icon}</Text><Text style={s.balanceTitle}>{title}</Text><Text style={s.balanceAmount}>{fmt(amount)} <Text style={s.afn}>AFN</Text></Text></View>;}
function Stat({title,value,color}){return <View style={s.stat}><Text style={s.statTitle}>{title}</Text><Text style={[s.statValue,{color}]}>{fmt(value)}</Text></View>;}
function RecordRow({item,onPress,onLongPress,onShare}){const t=TYPES.find(x=>x.key===item.type)||TYPES[0];return <View style={s.record}><Pressable onPress={onPress} onLongPress={onLongPress} style={{flexDirection:'row',alignItems:'center',gap:10,flex:1}}><View style={[s.recordDot,{backgroundColor:t.color}]}/><View style={s.recordMain}><Text style={s.rowTitle}>{item.category} · {t.label}</Text><Text style={s.rowSub}>{item.date}{item.note?' · '+item.note:''}</Text></View><Text style={[s.recordAmount,{color:t.color}]}>{fmt(item.amount)}</Text></Pressable>{onShare&&<Pressable onPress={onShare} style={{paddingHorizontal:8,paddingVertical:5}}><Text style={{fontSize:18,color:'#3478c8'}}>↗</Text></Pressable>}</View>;}
function ReportLine({title,value}){return <View style={s.reportLine}><Text style={s.reportTitle}>{title}</Text><Text style={s.reportValue}>{fmt(value)} AFN</Text></View>;}
function Empty(){return <View style={s.empty}><Text style={s.emptyIcon}>📋</Text><Text style={s.emptyText}>هنوز معامله‌ای ثبت نشده است.</Text></View>;}

const s=StyleSheet.create({
 safe:{flex:1,backgroundColor:'#f3f7f5'},center:{flex:1,alignItems:'center',justifyContent:'center',backgroundColor:'#f3f7f5'},brand:{fontSize:23,fontWeight:'900',color:'#176b4d',marginBottom:8},muted:{color:'#78877f'},
 header:{paddingHorizontal:18,paddingTop:8,paddingBottom:14,backgroundColor:'#f3f7f5'},bism:{textAlign:'center',fontSize:14,color:'#34745a',fontWeight:'700',marginBottom:10},hero:{backgroundColor:'#e1efe8',borderRadius:20,padding:18,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},title:{fontSize:22,fontWeight:'900',color:'#173f30'},subtitle:{fontSize:12,color:'#557466',marginTop:4},date:{fontSize:12,color:'#557466',marginTop:8},vehicle:{fontSize:34},
 page:{padding:16,paddingBottom:28,flexGrow:1},balanceRow:{flexDirection:'row',gap:10},balance:{flex:1,backgroundColor:'#fff',borderRadius:17,padding:14,borderWidth:1,borderColor:'#e6eeea'},balanceIcon:{fontSize:23},balanceTitle:{fontSize:12,color:'#718078',marginTop:8},balanceAmount:{fontSize:18,fontWeight:'900',color:'#174b37',marginTop:5},afn:{fontSize:10,color:'#718078'},stats:{flexDirection:'row',gap:8,marginTop:12},stat:{flex:1,backgroundColor:'#fff',padding:11,borderRadius:14,borderWidth:1,borderColor:'#e6eeea'},statTitle:{fontSize:11,color:'#718078'},statValue:{fontSize:15,fontWeight:'900',marginTop:8},section:{fontSize:16,fontWeight:'900',color:'#1c3e30',marginTop:22,marginBottom:12},actions:{flexDirection:'row',flexWrap:'wrap',gap:9},action:{width:'48%',backgroundColor:'#fff',borderWidth:1,borderRadius:14,padding:12,flexDirection:'row',alignItems:'center',gap:8},actionPlus:{fontSize:24,fontWeight:'700'},actionText:{fontSize:13,color:'#263d33',fontWeight:'700'},secondary:{flex:1,backgroundColor:'#e4eee9',borderRadius:12,padding:13,alignItems:'center'},secondaryText:{color:'#236448',fontWeight:'800'},record:{backgroundColor:'#fff',borderRadius:13,padding:12,marginBottom:8,flexDirection:'row',alignItems:'center',gap:10,borderWidth:1,borderColor:'#edf1ee'},recordDot:{width:9,height:9,borderRadius:5},recordMain:{flex:1},rowTitle:{fontSize:13,fontWeight:'800',color:'#263b31'},rowSub:{fontSize:11,color:'#89958f',marginTop:4},recordAmount:{fontSize:14,fontWeight:'900'},nav:{flexDirection:'row',backgroundColor:'#fff',borderTopWidth:1,borderColor:'#e5ece8',paddingTop:9,paddingBottom:Platform.OS==='android'?9:18},navItem:{flex:1,alignItems:'center',gap:3},navIcon:{fontSize:22,color:'#89978f'},navText:{fontSize:10,color:'#89978f'},navActive:{color:'#16734e',fontWeight:'900'},empty:{padding:28,alignItems:'center'},emptyIcon:{fontSize:30},emptyText:{color:'#8a9891',marginTop:8},reportCard:{backgroundColor:'#fff',borderRadius:15,padding:14,marginBottom:10,borderWidth:1,borderColor:'#e6eeea'},reportLine:{flexDirection:'row',justifyContent:'space-between',paddingVertical:8,borderBottomWidth:1,borderColor:'#f0f3f1'},reportTitle:{color:'#65766d',fontSize:13},reportValue:{color:'#1b513a',fontWeight:'800',fontSize:13},primary:{backgroundColor:'#176b4d',borderRadius:13,padding:15,alignItems:'center',marginTop:18,marginBottom:15},primaryText:{color:'#fff',fontSize:15,fontWeight:'900'},search:{backgroundColor:'#fff',borderRadius:12,padding:13,textAlign:'right',borderWidth:1,borderColor:'#e2eae5',color:'#203a2e'},summary:{fontSize:12,color:'#718078',marginVertical:12},hint:{fontSize:10,color:'#98a39d',textAlign:'center',padding:8},modalWrap:{flex:1,justifyContent:'flex-end',backgroundColor:'#0006'},modal:{backgroundColor:'#f7faf8',borderTopLeftRadius:23,borderTopRightRadius:23,padding:18,maxHeight:'92%'},modalHead:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',marginBottom:12},modalTitle:{fontSize:18,fontWeight:'900',color:'#1d4432'},close:{fontSize:20,color:'#75847b',padding:6},label:{fontSize:13,fontWeight:'800',color:'#40594c',marginTop:13,marginBottom:7},input:{backgroundColor:'#fff',borderWidth:1,borderColor:'#e0e9e3',borderRadius:11,padding:12,textAlign:'right',color:'#1f352a'},chips:{flexDirection:'row',flexWrap:'wrap',gap:7},chip:{borderWidth:1,borderColor:'#dce6df',borderRadius:20,paddingVertical:8,paddingHorizontal:12,backgroundColor:'#fff'},chipSelected:{backgroundColor:'#176b4d',borderColor:'#176b4d'},chipText:{fontSize:12,color:'#52665a'},deleteBtn:{padding:12,alignItems:'center'},deleteText:{color:'#c64d43',fontWeight:'800'}
})</ScrollView>:<View style={s.page}>
      <Text style={s.section}>{tab==='incomeList'?'فهرست درآمدها':tab==='expenseList'?'فهرست مصارف':tab==='exchange'?'معاملات صرافی':'تمام معاملات'}</Text>
      <TextInput style={s.search} value={search} onChangeText={setSearch} placeholder="جستجو در تاریخ، موضوع و توضیحات…" placeholderTextColor="#8b9993"/>
      <Text style={s.summary}>تعداد: {fmt(filtered.length)}   |   مجموع: {fmt(filtered.reduce((a,r)=>a+r.amount,0))} افغانی</Text>
      <FlatList data={filtered} keyExtractor={r=>String(r.id)} renderItem={({item})=><RecordRow item={item} onPress={()=>editRecord(item)} onLongPress={()=>deleteRecord(item)}/>} ListEmptyComponent={<Empty/>} contentContainerStyle={{paddingBottom:30}}/>
      <Text style={s.hint}>برای ویرایش یک معامله را لمس کنید؛ برای حذف آن را نگه دارید.</Text>
    </View>}
    <View style={s.nav}>{[{key:'home',icon:'⌂',name:'اصلی'},{key:'incomeList',icon:'↗',name:'درآمد'},{key:'expenseList',icon:'↘',name:'مصارف'},{key:'exchange',icon:'⇄',name:'صرافی'},{key:'allList',icon:'☷',name:'همه'},{key:'reports',icon:'▤',name:'گزارش'}].map(n=><Pressable key={n.key} onPress={()=>{setTab(n.key);setSearch('');}} style={s.navItem}><Text style={[s.navIcon,tab===n.key&&s.navActive]}>{n.icon}</Text><Text style={[s.navText,tab===n.key&&s.navActive]}>{n.name}</Text></Pressable>)}</View>
    <Modal visible={modal} animationType="slide" transparent onRequestClose={()=>setModal(false)}>
      <KeyboardAvoidingView style={s.modalWrap} behavior={Platform.OS==='ios'?'padding':undefined}><View style={s.modal}>
        <View style={s.modalHead}><Text style={s.modalTitle}>{editing?'ویرایش معامله':'ثبت معامله جدید'}</Text><Pressable onPress={()=>setModal(false)}><Text style={s.close}>✕</Text></Pressable></View>
        <ScrollView keyboardShouldPersistTaps="handled">
          <Text style={s.label}>نوع معامله</Text><View style={s.chips}>{TYPES.map(t=><Pressable key={t.key} onPress={()=>setKind(t.key)} style={[s.chip,kind===t.key&&{backgroundColor:t.color,borderColor:t.color}]}><Text style={[s.chipText,kind===t.key&&{color:'#fff'}]}>{t.label}</Text></Pressable>)}</View>
          <Text style={s.label}>تاریخ شمسی</Text><TextInput style={s.input} value={date} onChangeText={setDate} placeholder="۱۴۰۵/۰۱/۰۱" />
          <Text style={s.label}>مبلغ (افغانی)</Text><TextInput style={s.input} value={amount} onChangeText={setAmount} keyboardType="numeric" placeholder="مبلغ را وارد کنید"/>
          <Text style={s.label}>موضوع / دسته‌بندی</Text><View style={s.chips}>{(kind==='expense'?categories:kind==='income'?categories:['انتقال به صرافی','دریافت از صرافی']).map(c=><Pressable key={c} onPress={()=>setCategory(c)} style={[s.chip,category===c&&s.chipSelected]}><Text style={[s.chipText,category===c&&{color:'#fff'}]}>{c}</Text></Pressable>)}</View>
          <TextInput style={s.input} value={category} onChangeText={setCategory} placeholder="نام موضوع یا دسته‌بندی"/>
          <Text style={s.label}>توضیحات (اختیاری)</Text><TextInput style={[s.input,{height:82,textAlignVertical:'top'}]} value={note} onChangeText={setNote} multiline placeholder="توضیحات معامله…"/>
          <Pressable style={s.primary} onPress={save}><Text style={s.primaryText}>{editing?'ذخیره تغییرات':'ثبت معامله'}</Text></Pressable>
          {editing&&<Pressable style={s.deleteBtn} onPress={()=>{setModal(false);deleteRecord(editing);}}><Text style={s.deleteText}>حذف این معامله</Text></Pressable>}
        </ScrollView>
      </View></KeyboardAvoidingView>
    </Modal>
  </SafeAreaView>;
}

function label(type){return TYPES.find(t=>t.key===type)?.label||type;}
function esc(v){return String(v).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));}
function Balance({title,amount,icon}){return <View style={s.balance}><Text style={s.balanceIcon}>{icon}</Text><Text style={s.balanceTitle}>{title}</Text><Text style={s.balanceAmount}>{fmt(amount)} <Text style={s.afn}>AFN</Text></Text></View>;}
function Stat({title,value,color}){return <View style={s.stat}><Text style={s.statTitle}>{title}</Text><Text style={[s.statValue,{color}]}>{fmt(value)}</Text></View>;}
function RecordRow({item,onPress,onLongPress}){const t=TYPES.find(x=>x.key===item.type)||TYPES[0];return <Pressable onPress={onPress} onLongPress={onLongPress} style={s.record}><View style={[s.recordDot,{backgroundColor:t.color}]}/><View style={s.recordMain}><Text style={s.rowTitle}>{item.category} · {t.label}</Text><Text style={s.rowSub}>{item.date}{item.note?' · '+item.note:''}</Text></View><Text style={[s.recordAmount,{color:t.color}]}>{fmt(item.amount)}</Text></Pressable>;}
function ReportLine({title,value}){return <View style={s.reportLine}><Text style={s.reportTitle}>{title}</Text><Text style={s.reportValue}>{fmt(value)} AFN</Text></View>;}
function Empty(){return <View style={s.empty}><Text style={s.emptyIcon}>📋</Text><Text style={s.emptyText}>هنوز معامله‌ای ثبت نشده است.</Text></View>;}

const s=StyleSheet.create({
 safe:{flex:1,backgroundColor:'#f3f7f5'},center:{flex:1,alignItems:'center',justifyContent:'center',backgroundColor:'#f3f7f5'},brand:{fontSize:23,fontWeight:'900',color:'#176b4d',marginBottom:8},muted:{color:'#78877f'},
 header:{paddingHorizontal:18,paddingTop:8,paddingBottom:14,backgroundColor:'#f3f7f5'},bism:{textAlign:'center',fontSize:14,color:'#34745a',fontWeight:'700',marginBottom:10},hero:{backgroundColor:'#e1efe8',borderRadius:20,padding:18,flexDirection:'row',alignItems:'center',justifyContent:'space-between'},title:{fontSize:22,fontWeight:'900',color:'#173f30'},subtitle:{fontSize:12,color:'#557466',marginTop:4},date:{fontSize:12,color:'#557466',marginTop:8},vehicle:{fontSize:34},
 page:{padding:16,paddingBottom:28,flexGrow:1},balanceRow:{flexDirection:'row',gap:10},balance:{flex:1,backgroundColor:'#fff',borderRadius:17,padding:14,borderWidth:1,borderColor:'#e6eeea'},balanceIcon:{fontSize:23},balanceTitle:{fontSize:12,color:'#718078',marginTop:8},balanceAmount:{fontSize:18,fontWeight:'900',color:'#174b37',marginTop:5},afn:{fontSize:10,color:'#718078'},stats:{flexDirection:'row',gap:8,marginTop:12},stat:{flex:1,backgroundColor:'#fff',padding:11,borderRadius:14,borderWidth:1,borderColor:'#e6eeea'},statTitle:{fontSize:11,color:'#718078'},statValue:{fontSize:15,fontWeight:'900',marginTop:8},section:{fontSize:16,fontWeight:'900',color:'#1c3e30',marginTop:22,marginBottom:12},actions:{flexDirection:'row',flexWrap:'wrap',gap:9},action:{width:'48%',backgroundColor:'#fff',borderWidth:1,borderRadius:14,padding:12,flexDirection:'row',alignItems:'center',gap:8},actionPlus:{fontSize:24,fontWeight:'700'},actionText:{fontSize:13,color:'#263d33',fontWeight:'700'},secondary:{flex:1,backgroundColor:'#e4eee9',borderRadius:12,padding:13,alignItems:'center'},secondaryText:{color:'#236448',fontWeight:'800'},record:{backgroundColor:'#fff',borderRadius:13,padding:12,marginBottom:8,flexDirection:'row',alignItems:'center',gap:10,borderWidth:1,borderColor:'#edf1ee'},recordDot:{width:9,height:9,borderRadius:5},recordMain:{flex:1},rowTitle:{fontSize:13,fontWeight:'800',color:'#263b31'},rowSub:{fontSize:11,color:'#89958f',marginTop:4},recordAmount:{fontSize:14,fontWeight:'900'},nav:{flexDirection:'row',backgroundColor:'#fff',borderTopWidth:1,borderColor:'#e5ece8',paddingTop:9,paddingBottom:Platform.OS==='android'?9:18},navItem:{flex:1,alignItems:'center',gap:3},navIcon:{fontSize:22,color:'#89978f'},navText:{fontSize:10,color:'#89978f'},navActive:{color:'#16734e',fontWeight:'900'},empty:{padding:28,alignItems:'center'},emptyIcon:{fontSize:30},emptyText:{color:'#8a9891',marginTop:8},reportCard:{backgroundColor:'#fff',borderRadius:15,padding:14,marginBottom:10,borderWidth:1,borderColor:'#e6eeea'},reportLine:{flexDirection:'row',justifyContent:'space-between',paddingVertical:8,borderBottomWidth:1,borderColor:'#f0f3f1'},reportTitle:{color:'#65766d',fontSize:13},reportValue:{color:'#1b513a',fontWeight:'800',fontSize:13},primary:{backgroundColor:'#176b4d',borderRadius:13,padding:15,alignItems:'center',marginTop:18,marginBottom:15},primaryText:{color:'#fff',fontSize:15,fontWeight:'900'},search:{backgroundColor:'#fff',borderRadius:12,padding:13,textAlign:'right',borderWidth:1,borderColor:'#e2eae5',color:'#203a2e'},summary:{fontSize:12,color:'#718078',marginVertical:12},hint:{fontSize:10,color:'#98a39d',textAlign:'center',padding:8},modalWrap:{flex:1,justifyContent:'flex-end',backgroundColor:'#0006'},modal:{backgroundColor:'#f7faf8',borderTopLeftRadius:23,borderTopRightRadius:23,padding:18,maxHeight:'92%'},modalHead:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',marginBottom:12},modalTitle:{fontSize:18,fontWeight:'900',color:'#1d4432'},close:{fontSize:20,color:'#75847b',padding:6},label:{fontSize:13,fontWeight:'800',color:'#40594c',marginTop:13,marginBottom:7},input:{backgroundColor:'#fff',borderWidth:1,borderColor:'#e0e9e3',borderRadius:11,padding:12,textAlign:'right',color:'#1f352a'},chips:{flexDirection:'row',flexWrap:'wrap',gap:7},chip:{borderWidth:1,borderColor:'#dce6df',borderRadius:20,paddingVertical:8,paddingHorizontal:12,backgroundColor:'#fff'},chipSelected:{backgroundColor:'#176b4d',borderColor:'#176b4d'},chipText:{fontSize:12,color:'#52665a'},deleteBtn:{padding:12,alignItems:'center'},deleteText:{color:'#c64d43',fontWeight:'800'}
});