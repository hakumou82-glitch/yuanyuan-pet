# faster-whisper 常驻识别进程：模型只加载一次，之后按 WAV 文件路径逐句识别
import sys
import os

sys.stdout.reconfigure(encoding='utf-8')
sys.stdin.reconfigure(encoding='utf-8')

from faster_whisper import WhisperModel

MODEL_SIZE = os.environ.get('WHISPER_MODEL', 'small')

try:
    model = WhisperModel(MODEL_SIZE, device='cpu', compute_type='int8')
except Exception as e:
    print('ERROR:模型加载失败 ' + str(e), flush=True)
    sys.exit(1)

print('READY', flush=True)

for line in sys.stdin:
    path = line.strip()
    if not path:
        continue
    try:
        segments, _ = model.transcribe(
            path,
            language='zh',
            beam_size=1,
            vad_filter=True,
            initial_prompt='以下是普通话对话，请使用简体中文。',
        )
        text = ''.join(seg.text for seg in segments).strip()
        print('RESULT:' + text, flush=True)
    except Exception as e:
        print('ERROR:' + str(e), flush=True)
