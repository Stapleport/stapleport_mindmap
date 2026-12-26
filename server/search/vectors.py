"""Local CPU path embeddings. Read JSON lines on stdin, return only scores."""
import hashlib
import json
import os
import sqlite3
import sys
from functools import lru_cache
from pathlib import Path
from time import perf_counter

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

os.umask(0o077)
start = perf_counter()
home = Path(sys.prefix).parent
# Profile selection is local to the host. Project files and tool arguments never supply paths.
embedder = os.environ.get('MINDMAP_EMBEDDER') or 'small'
reranker = os.environ.get('MINDMAP_RERANKER') or 'base'
root, namespace, prefix = {
    'small': (home, 'bge-small-zh-v1.5-75c43b0', '为这个句子生成表示以用于检索相关文章：'),
    'm3': (home / 'm3', 'bge-m3-4de1325', ''),
}[embedder]
rank_root = {'base': home / 'rerank', 'light': home / 'light'}[reranker]
tokenizer = Tokenizer.from_file(str(root / 'tokenizer.json'))
tokenizer.enable_truncation(max_length=512)
if embedder == 'm3':
    tokenizer.enable_padding(pad_id=1, pad_token='<pad>')
else:
    tokenizer.enable_padding()
options = ort.SessionOptions()
options.intra_op_num_threads = 2
options.inter_op_num_threads = 1
model = ort.InferenceSession(str(root / 'model_quantized.onnx'), options, providers=['CPUExecutionProvider'])


@lru_cache(maxsize=1)
def load_reranker():
    root = rank_root
    encoder = Tokenizer.from_file(str(root / 'tokenizer.json'))
    encoder.enable_truncation(max_length=192)
    pad = '[PAD]' if reranker == 'light' else '<pad>'
    encoder.enable_padding(pad_id=encoder.token_to_id(pad), pad_token=pad)
    settings = ort.SessionOptions()
    settings.intra_op_num_threads = 4
    settings.inter_op_num_threads = 1
    settings.add_session_config_entry('session.intra_op.allow_spinning', '0')
    ranker = ort.InferenceSession(str(root / 'model_quantized.onnx'), settings, providers=['CPUExecutionProvider'])
    return encoder, ranker


def rerank(pairs):
    if not pairs:
        return []
    if not all((rank_root / name).is_file() for name in ('tokenizer.json', 'model_quantized.onnx')):
        return None
    encoder, ranker = load_reranker()
    scores = []
    for offset in range(0, len(pairs), 8):
        batch = encoder.encode_batch([tuple(pair) for pair in pairs[offset:offset + 8]])
        inputs = {'input_ids': np.array([x.ids for x in batch], dtype=np.int64),
                  'attention_mask': np.array([x.attention_mask for x in batch], dtype=np.int64)}
        if reranker == 'light':
            inputs['token_type_ids'] = np.array([x.type_ids for x in batch], dtype=np.int64)
        logits = ranker.run(['logits'], inputs)[0].ravel()
        scores.extend((1 / (1 + np.exp(-logits))).tolist())
    return scores


def embed(texts):
    for text in texts:
        batch = tokenizer.encode_batch([text])
        inputs = {'input_ids': np.array([x.ids for x in batch], dtype=np.int64),
                  'attention_mask': np.array([x.attention_mask for x in batch], dtype=np.int64)}
        if embedder == 'small':
            inputs['token_type_ids'] = np.array([x.type_ids for x in batch], dtype=np.int64)
        vectors = model.run(['last_hidden_state'], inputs)[0][:, 0]
        yield from vectors / np.linalg.norm(vectors, axis=1, keepdims=True)


def key(text):
    return hashlib.sha256((namespace+'-quantized-cls512-single\0'+text).encode()).digest()


db = sqlite3.connect(home / 'paths.sqlite', timeout=15)
db.execute('CREATE TABLE IF NOT EXISTS vectors (digest BLOB PRIMARY KEY, value BLOB NOT NULL)')
previous = None
matrix = None


def respond(request):
    global previous, matrix
    start = perf_counter()
    if 'pairs' in request:
        probabilities = rerank(request['pairs'])
        return {'probabilities': probabilities, 'rerankMs': round((perf_counter()-start)*1000, 3)}
    keys = tuple(key(t) for t in request['docs'])
    new = {}
    if keys != previous:
        saved, missing = {}, {}
        for digest, text in zip(keys, request['docs']):
            if digest in saved or digest in missing:
                continue
            row = db.execute('SELECT value FROM vectors WHERE digest=?', (digest,)).fetchone()
            if row:
                saved[digest] = np.frombuffer(row[0], dtype=np.float32)
            else:
                missing[digest] = text
        # Checkpoint cold builds without holding a SQLite writer lock during inference.
        pending = list(missing)
        for offset in range(0, len(pending), 16):
            chunk = pending[offset:offset + 16]
            batch = dict(zip(chunk, embed([missing[k] for k in chunk])))
            with db:
                db.executemany('INSERT OR REPLACE INTO vectors VALUES (?, ?)', [(k, v.tobytes()) for k, v in batch.items()])
            new.update(batch)
            if offset + len(chunk) < len(pending):
                print('progress', flush=True)
        saved.update(new)
        matrix = np.stack([saved[k] for k in keys])
        previous = keys
    indexed = perf_counter()
    questions = [prefix+q for q in request['queries']]
    vectors = np.stack(list(embed(questions)))
    encoded = perf_counter()
    scores = vectors @ matrix.T
    matched = perf_counter()
    return {'embedder': embedder, 'reranker': reranker, 'dimensions': matrix.shape[1],
            'scores': scores.tolist(), 'encoded': len(new), 'paths': len(keys),
            'setupMs': round((indexed-start)*1000), 'queryMs': round((matched-indexed)*1000),
            'embedMs': round((encoded-indexed)*1000, 3), 'matchMs': round((matched-encoded)*1000, 3)}


for line in sys.stdin.buffer:
    try:
        print(json.dumps(respond(json.loads(line)), allow_nan=False), flush=True)
    except Exception:
        print('{"error":true}', flush=True)
    finally:
        del line
