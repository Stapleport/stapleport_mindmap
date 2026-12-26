"""Install local inference outside the checkout. No project or question is read."""
import argparse
import hashlib
import os
import shutil
import subprocess
import tempfile
import urllib.request
import venv
from pathlib import Path


def digest(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def install_model(directory, repository, revision, tokenizer_sha, model_sha):
    directory.mkdir(parents=True, exist_ok=True)
    base = f'https://huggingface.co/{repository}/resolve/{revision}/'
    for name, expected in [('tokenizer.json', tokenizer_sha), ('onnx/model_quantized.onnx', model_sha)]:
        file = directory / Path(name).name
        if file.is_file() and digest(file) == expected:
            continue
        with tempfile.TemporaryDirectory(dir=directory) as temp:
            path = Path(temp) / file.name
            with urllib.request.urlopen(base + name, timeout=120) as response, path.open('wb') as output:
                shutil.copyfileobj(response, output)
            if digest(path) != expected:
                raise ValueError(f'模型校验失败 {repository}/{name}')
            path.replace(file)


parser = argparse.ArgumentParser(description='安装本地检索模型与依赖')
parser.add_argument('--benchmark', action='store_true', help='同时安装评测依赖')
parser.add_argument('--rerank', action='store_true', help='同时安装 BGE 跨编码器重排模型')
parser.add_argument('--m3', action='store_true', help='同时安装 BGE-M3 稠密向量模型')
parser.add_argument('--light', action='store_true', help='同时安装 Kurolace 中文轻量重排模型')
args = parser.parse_args()
os.umask(0o077)
home = Path(os.getenv('MINDMAP_VECTOR_HOME') or Path.home()/'.cache'/'mindmap-vectors-v1').resolve()
home.mkdir(parents=True, exist_ok=True)
env = home / 'venv'
venv.create(env, with_pip=True, symlinks=os.name != 'nt')
python = env / ('Scripts/python.exe' if os.name == 'nt' else 'bin/python')
deps = ['onnxruntime==1.23.2', 'tokenizers==0.22.2', 'numpy==2.4.3']
if args.benchmark:
    deps.append('tiktoken==0.12.0')
subprocess.run([python, '-m', 'pip', 'install', *deps], check=True)
install_model(
    home, 'Xenova/bge-small-zh-v1.5', '75c43b069aac4d136ba6bc1122f995fedcfd2781',
    '48cea5d44424912a6fd1ea647bf4fe50b55ab8b1e5879c3275f80e339e8fae26',
    '15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc',
)
if args.rerank:
    install_model(
        home / 'rerank', 'Xenova/bge-reranker-base', '280bcc27a84e0b898c251e06fddb25171bd9b101',
        '48564c5c7d3fa64d85d95e65414a542385f88b0f128fd8d4163fd7a57f2be05c',
        'dd98f3e67837d23210a6b7550c08cced4f61845b940ac45be3565840a10f3244',
    )
if args.m3:
    install_model(
        home / 'm3', 'Xenova/bge-m3', '4de13258303883538bd53b696b452bf8099f0858',
        '6710678b12670bc442b99edc952c4d996ae309a7020c1fa0096dd245c2faf790',
        '0826f8c1ab9edf1801db86c61919d4d108e8bfc0b809ec823ad366882ff0b77d',
    )
if args.light:
    install_model(
        home / 'light', 'kurolace/kurolace-reranker-tiny-zh-v1', 'f243d9b047af0a2fc88b69db9260237ddc04c7de',
        '52e31e57f204b144d83a69f4f28819c207c4e13882f410aadfec309271c16553',
        'cfb9a598cdf921019b8a49457b40d8f67b8ab46ec2ff7fa2bbc874c0ef2e9961',
    )
print('模型已就绪', home)
if args.m3 or args.light:
    print('安装不会改变默认模型。启动工程主机或 CLI 前设置以下环境变量以切换模型。')
    if args.m3:
        print('MINDMAP_EMBEDDER=m3')
    if args.light:
        print('MINDMAP_RERANKER=light')
