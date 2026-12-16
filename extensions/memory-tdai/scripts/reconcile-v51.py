"""Offline reconciliation. Dry-run by default. No network or text output."""
from pathlib import Path
import argparse, json, math, os, re, sqlite3, struct, time

def connect(file, extension, mode='ro', immutable=False):
    uri = file.resolve().as_uri() + '?mode=' + mode + ('&immutable=1' if immutable else '')
    db = sqlite3.connect(uri, uri=True, timeout=3, isolation_level=None)
    db.enable_load_extension(True)
    db.load_extension(str(extension.resolve()))
    db.enable_load_extension(False)
    return db

def evidence(data, db):
    pending = {}
    for (qid,) in db.execute("""SELECT qa_id FROM qa_pairs WHERE session_key IS NULL AND
            session_id IS NULL AND q_timestamp IS NULL AND a_timestamp IS NULL
            AND q_record_id IS NULL AND a_record_id IS NULL"""):
        m = re.fullmatch(r'qa_(.+)_(\d{13})_(\d{13})', qid)
        if not m: continue
        k,t,u = m.groups()
        if 0 <= int(u)-int(t) < 86400000 and int(u)<=time.time()*1000:
            pending[qid] = ((k,int(t),'user'), (k,int(u),'assistant'))
    events = {key:set() for pair in pending.values() for key in pair}
    if not events: return []
    for file in sorted((data/'conversations').glob('*.jsonl')):
        with file.open(encoding='utf8') as lines:
            for line in lines:
                try:
                    ev = json.loads(line)
                    key = (ev['sessionKey'],int(ev['timestamp']),ev['role'])
                    if key in events: events[key].add((ev['sessionId'],ev['id']))
                except (KeyError,ValueError,TypeError):
                    continue
    rows = []
    for qid,(q,a) in pending.items():
        if len(events[q])!=1 or len(events[a])!=1: continue
        (qs,qi), = events[q]
        (ans,ai), = events[a]
        if not qs or qs!=ans or not qi or not ai or qi==ai: continue
        rows.append((q[0],qs,qi,ai,q[1],a[1],qid))
    return rows

def meta(db):
    return dict(db.execute("SELECT key,value FROM embedding_meta WHERE key IN ('model','dimensions','distance_metric')"))

def vectors(db, backups, ext):
    missing = dict(db.execute('SELECT record_id,content FROM l1_records WHERE record_id NOT IN (SELECT id FROM l1_vec_rowids)'))
    if not missing: return []
    info = meta(db)
    assert len(info)==3 and info['model'] and info['distance_metric']=='cosine'
    dims = int(info['dimensions'])
    found = {}
    for file in backups:
        if not file.is_file() or Path(str(file)+'-wal').exists(): continue
        src = connect(file, ext, immutable=True)
        try:
            if meta(src)!=info: continue
            for key,txt,vec in src.execute('SELECT r.record_id,r.content,v.embedding FROM l1_records r JOIN l1_vec v ON r.record_id=v.record_id'):
                if key not in missing or not txt or missing[key]!=txt or len(vec)!=dims*4: continue
                norm = sum(x*x for x in struct.unpack('<%df'%dims,vec))
                if not math.isfinite(norm) or norm<=0: continue
                if key in found and found[key]!=vec: found[key]=None
                else: found[key]=vec
        finally: src.close()
    return [(k,v,missing[k]) for k,v in found.items() if v is not None]

def audit(db):
    result = {}
    for table,key,vec in [('l0_conversations','record_id','l0_vec'),('l1_records','record_id','l1_vec'),('qa_pairs','qa_id','qa_vec')]:
        result[table] = db.execute('SELECT count(*) FROM '+table).fetchone()[0]
        result[vec+'_missing'] = db.execute(f'SELECT count(*) FROM {table} WHERE {key} NOT IN (SELECT id FROM {vec}_rowids)').fetchone()[0]
    for layer,table in [('l0','l0_conversations'),('l1','l1_records')]:
        result[layer+'_orphan'] = db.execute(f'SELECT count(*) FROM {layer}_fts WHERE record_id NOT IN (SELECT record_id FROM {table})').fetchone()[0]
        result[layer+'_fts_missing'] = db.execute(f'SELECT count(*) FROM {table} WHERE record_id NOT IN (SELECT record_id FROM {layer}_fts)').fetchone()[0]
    result['unowned'] = db.execute("SELECT count(*) FROM qa_pairs WHERE session_key IS NULL OR session_key=''").fetchone()[0]
    return result

def apply(db,rows,vecs,commit):
    before = audit(db)
    print('before',before,'verified QA',len(rows),'verified vectors',len(vecs))
    if not commit: return
    db.execute('BEGIN IMMEDIATE')
    try:
        db.executemany("""UPDATE qa_pairs SET session_key=?,session_id=?,q_record_id=?,a_record_id=?,
            q_timestamp=?,a_timestamp=?,combined_text=coalesce(combined_text,'Q: '||question||char(10)||'A: '||answer)
            WHERE qa_id=? AND session_key IS NULL AND session_id IS NULL AND q_timestamp IS NULL
            AND a_timestamp IS NULL AND q_record_id IS NULL AND a_record_id IS NULL""", rows)
        for k,v,content in vecs:
            row=db.execute('SELECT updated_time FROM l1_records WHERE record_id=? AND content=? AND NOT EXISTS (SELECT 1 FROM l1_vec_rowids WHERE id=?)',(k,content,k)).fetchone()
            if row: db.execute('INSERT INTO l1_vec(record_id,embedding,updated_time) VALUES(?,?,?)',(k,v,row[0] or ''))
        for layer,table in [('l0','l0_conversations'),('l1','l1_records')]:
            db.execute(f'DELETE FROM {layer}_fts WHERE record_id NOT IN (SELECT record_id FROM {table})')
        after = audit(db)
        for table in ['qa_pairs','l0_conversations','l1_records']: assert before[table]==after[table]
        assert after['l1_orphan']==after['l0_orphan']==0
        assert after['unowned']==before['unowned']-len(rows)
        assert after['l1_vec_missing']==before['l1_vec_missing']-len(vecs)
        db.execute('COMMIT')
        print('after',after)
    except BaseException:
        db.execute('ROLLBACK')
        raise

if __name__=='__main__':
    os.umask(0o077)
    parser=argparse.ArgumentParser()
    parser.add_argument('data',type=Path)
    parser.add_argument('db',type=Path)
    parser.add_argument('extension',type=Path)
    parser.add_argument('backups',type=Path,nargs='*')
    parser.add_argument('--apply',action='store_true')
    args=parser.parse_args()
    db=connect(args.db,args.extension,'rw' if args.apply else 'ro')
    rows=evidence(args.data,db)
    vecs=vectors(db,args.backups,args.extension)
    stats=audit(db)
    if args.apply and not (rows or vecs or stats["l1_orphan"] or stats["l0_orphan"]):
        print("already reconciled",stats)
        db.close()
        raise SystemExit(0)
    if args.apply:
        # A fresh SQLite backup is mandatory before any live change.
        dst=args.db.with_name(args.db.name+'.pre51-'+str(time.time_ns()))
        backup=sqlite3.connect(dst)
        db.backup(backup,pages=512,sleep=.05)
        assert backup.execute('PRAGMA quick_check').fetchone()==('ok',)
        backup.close()
        dst.chmod(0o600)
        print('restore point',dst.name)
    apply(db,rows,vecs,args.apply)
    db.close()

