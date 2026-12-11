#!/usr/bin/env python3
"""
Referencia de NanoTrack V2 para las pruebas (no la usa la app).

Arma un video de prueba sintético (fondo con manchas y un objeto con dibujos que COCO no conoce, que se mueve,
se agranda y vuelve), lo sigue con el seguidor de Python del autor (nano_tracker.py + get_subwindow de
base_tracker.py, copiados en cuentas) corriendo los ONNX originales con onnxruntime, y guarda:
  - <salida>/cuadros/NNN.png         los cuadros (para seguir el mismo video en el navegador)
  - <salida>/referencia.json         caja y puntaje de cada cuadro
  - tests/fixtures/nanotrack-referencia.json   dos salidas crudas de la red con el estado y lo que da el
                                      posprocesamiento (para tests/nanotrack.test.js)
Con --opencv compara además con cv2.TrackerNano (solo informa).

Uso: python scripts/referencia_nanotrack.py backbone.onnx head.onnx carpeta_salida [--opencv]
Necesita numpy, opencv-python, onnx y onnxruntime.
"""
import json
import os
import sys

import cv2
import numpy as np
import onnx
import onnxruntime as ort

EXEMPLAR, INSTANCE, CONTEXT, STRIDE, OUT = 127, 255, 0.5, 16, 16
WINDOW_INFLUENCE, PENALTY_K, LR = 0.490, 0.150, 0.385


def get_subwindow(im, pos, model_sz, original_sz, avg_chans):
    sz = original_sz
    im_sz = im.shape
    c = (original_sz + 1) / 2
    context_xmin = np.floor(pos[0] - c + 0.5)
    context_xmax = context_xmin + sz - 1
    context_ymin = np.floor(pos[1] - c + 0.5)
    context_ymax = context_ymin + sz - 1
    left_pad = int(max(0., -context_xmin))
    top_pad = int(max(0., -context_ymin))
    right_pad = int(max(0., context_xmax - im_sz[1] + 1))
    bottom_pad = int(max(0., context_ymax - im_sz[0] + 1))
    context_xmin += left_pad
    context_xmax += left_pad
    context_ymin += top_pad
    context_ymax += top_pad
    r, c, k = im.shape
    if any([top_pad, bottom_pad, left_pad, right_pad]):
        te_im = np.zeros((r + top_pad + bottom_pad, c + left_pad + right_pad, k), np.uint8)
        te_im[top_pad:top_pad + r, left_pad:left_pad + c, :] = im
        if top_pad:
            te_im[0:top_pad, left_pad:left_pad + c, :] = avg_chans
        if bottom_pad:
            te_im[r + top_pad:, left_pad:left_pad + c, :] = avg_chans
        if left_pad:
            te_im[:, 0:left_pad, :] = avg_chans
        if right_pad:
            te_im[:, c + left_pad:, :] = avg_chans
        im_patch = te_im[int(context_ymin):int(context_ymax + 1), int(context_xmin):int(context_xmax + 1), :]
    else:
        im_patch = im[int(context_ymin):int(context_ymax + 1), int(context_xmin):int(context_xmax + 1), :]
    if model_sz != original_sz:
        im_patch = cv2.resize(im_patch, (model_sz, model_sz))
    return im_patch.transpose(2, 0, 1)[np.newaxis].astype(np.float32)


class Referencia:
    def __init__(self, backbone, head):
        # El ONNX del backbone dice 255 × 255 fijo, pero también se usa con la plantilla de 127 × 127:
        # se deja libre el alto y el ancho de la entrada (como hace OpenCV)
        m = onnx.load(backbone)
        for d, n in zip(m.graph.input[0].type.tensor_type.shape.dim[2:], ('alto', 'ancho')):
            d.ClearField('dim_value')
            d.dim_param = n
        for d, n in zip(m.graph.output[0].type.tensor_type.shape.dim[2:], ('alto_salida', 'ancho_salida')):
            d.ClearField('dim_value')
            d.dim_param = n
        so = ort.SessionOptions()
        so.log_severity_level = 3  # sin el aviso de la forma de la salida (la del ONNX dice 16 × 16 fijo)
        self.bb = ort.InferenceSession(m.SerializeToString(), so, providers=['CPUExecutionProvider'])
        self.hd = ort.InferenceSession(head, so, providers=['CPUExecutionProvider'])
        hanning = np.hanning(OUT)
        self.window = np.outer(hanning, hanning).flatten()
        ori = -(OUT // 2) * STRIDE
        x, y = np.meshgrid([ori + STRIDE * d for d in range(OUT)], [ori + STRIDE * d for d in range(OUT)])
        self.points = np.stack([x.flatten(), y.flatten()], 1).astype(np.float32)

    def init(self, img, bbox):
        self.center_pos = np.array([bbox[0] + (bbox[2] - 1) / 2, bbox[1] + (bbox[3] - 1) / 2])
        self.size = np.array([bbox[2], bbox[3]], dtype=np.float64)
        w_z = self.size[0] + CONTEXT * np.sum(self.size)
        h_z = self.size[1] + CONTEXT * np.sum(self.size)
        s_z = round(np.sqrt(w_z * h_z))
        self.channel_average = np.mean(img, axis=(0, 1))
        z = get_subwindow(img, self.center_pos, EXEMPLAR, s_z, self.channel_average)
        self.zf = self.bb.run(None, {'input': z})[0]

    def track(self, img):
        w_z = self.size[0] + CONTEXT * np.sum(self.size)
        h_z = self.size[1] + CONTEXT * np.sum(self.size)
        s_z = np.sqrt(w_z * h_z)
        scale_z = EXEMPLAR / s_z
        s_x = s_z * (INSTANCE / EXEMPLAR)
        estado = {'cx': float(self.center_pos[0]), 'cy': float(self.center_pos[1]),
                  'w': float(self.size[0]), 'h': float(self.size[1]), 'ancho': img.shape[1], 'alto': img.shape[0]}
        x = get_subwindow(img, self.center_pos, INSTANCE, round(s_x), self.channel_average)
        xf = self.bb.run(None, {'input': x})[0]
        cls, loc = self.hd.run(None, {'input1': self.zf, 'input2': xf})
        e = np.exp(cls[0] - cls[0].max(0))
        score = (e[1] / e.sum(0)).reshape(-1)
        d = loc[0].reshape(4, -1).copy()
        x1 = self.points[:, 0] - d[0]
        y1 = self.points[:, 1] - d[1]
        x2 = self.points[:, 0] + d[2]
        y2 = self.points[:, 1] + d[3]
        pred = np.stack([(x1 + x2) / 2, (y1 + y2) / 2, x2 - x1, y2 - y1])

        def change(r):
            return np.maximum(r, 1. / r)

        def sz(w, h):
            pad = (w + h) * 0.5
            return np.sqrt((w + pad) * (h + pad))

        s_c = change(sz(pred[2], pred[3]) / sz(self.size[0] * scale_z, self.size[1] * scale_z))
        r_c = change((self.size[0] / self.size[1]) / (pred[2] / pred[3]))
        penalty = np.exp(-(r_c * s_c - 1) * PENALTY_K)
        pscore = penalty * score * (1 - WINDOW_INFLUENCE) + self.window * WINDOW_INFLUENCE
        best = int(np.argmax(pscore))
        bbox = pred[:, best] / scale_z
        lr = penalty[best] * score[best] * LR
        cx = bbox[0] + self.center_pos[0]
        cy = bbox[1] + self.center_pos[1]
        width = self.size[0] * (1 - lr) + bbox[2] * lr
        height = self.size[1] * (1 - lr) + bbox[3] * lr
        cx = max(0, min(cx, img.shape[1]))
        cy = max(0, min(cy, img.shape[0]))
        width = max(10, min(width, img.shape[1]))
        height = max(10, min(height, img.shape[0]))
        self.center_pos = np.array([cx, cy])
        self.size = np.array([width, height])
        return {'bbox': [cx - width / 2, cy - height / 2, width, height], 'score': float(score[best]), 'best': best,
                'cls': cls[0], 'loc': loc[0], 'estado': estado}


# ----------------------------------------------------------------------
# Video de prueba
# ----------------------------------------------------------------------
ANCHO, ALTO, CUADROS = 480, 360, 90


def fondo(rng):
    f = np.zeros((ALTO, ANCHO, 3), np.uint8)
    f[:] = (150, 160, 170)
    for _ in range(70):
        c = tuple(int(v) for v in rng.integers(40, 230, 3))
        cv2.circle(f, (int(rng.integers(0, ANCHO)), int(rng.integers(0, ALTO))), int(rng.integers(6, 40)), c, -1)
    for _ in range(25):
        c = tuple(int(v) for v in rng.integers(40, 230, 3))
        p = (int(rng.integers(0, ANCHO)), int(rng.integers(0, ALTO)))
        cv2.rectangle(f, p, (p[0] + int(rng.integers(10, 60)), p[1] + int(rng.integers(10, 60))), c, -1)
    return cv2.GaussianBlur(f, (5, 5), 0)


def objeto(lado):
    """Una tarjeta con dibujos (no es nada que conozca COCO)."""
    o = np.zeros((64, 64, 3), np.uint8)
    o[:] = (30, 90, 200)
    cv2.rectangle(o, (6, 6), (57, 57), (240, 240, 240), 3)
    cv2.circle(o, (22, 24), 10, (20, 200, 240), -1)
    cv2.line(o, (8, 50), (56, 36), (10, 10, 10), 4)
    cv2.rectangle(o, (36, 12), (52, 28), (200, 40, 160), -1)
    return cv2.resize(o, (lado, lado), interpolation=cv2.INTER_AREA)


def trayectoria(i):
    """Centro y lado del objeto en el cuadro i: se mueve, se agranda (se acerca) y vuelve."""
    t = i / (CUADROS - 1)
    cx = 240 + 120 * np.sin(2 * np.pi * t)
    cy = 180 + 60 * np.sin(4 * np.pi * t)
    lado = int(round(72 + 28 * np.sin(np.pi * t)))
    return cx, cy, lado


def cuadro(base, i):
    f = base.copy()
    cx, cy, lado = trayectoria(i)
    o = objeto(lado)
    x0, y0 = int(round(cx - lado / 2)), int(round(cy - lado / 2))
    f[y0:y0 + lado, x0:x0 + lado] = o
    return f, [x0, y0, lado, lado]


def main():
    if len(sys.argv) < 4:
        print(__doc__)
        sys.exit(1)
    backbone, head, salida = sys.argv[1:4]
    os.makedirs(os.path.join(salida, 'cuadros'), exist_ok=True)
    rng = np.random.default_rng(5)
    base = fondo(rng)
    ref = Referencia(backbone, head)
    resultados = []
    fixtures = []
    primero, verdad0 = cuadro(base, 0)
    ref.init(primero, verdad0)
    cv2.imwrite(os.path.join(salida, 'cuadros', '000.png'), primero)
    for i in range(1, CUADROS):
        f, verdad = cuadro(base, i)
        cv2.imwrite(os.path.join(salida, 'cuadros', f'{i:03d}.png'), f)
        r = ref.track(f)
        resultados.append({'cuadro': i, 'caja': [round(v, 3) for v in r['bbox']], 'puntaje': round(r['score'], 5), 'verdad': verdad})
        if i in (1, 45):
            # NCHW → NHWC (como las devuelve el ejecutor de la app)
            cls = r['cls'].transpose(1, 2, 0).reshape(-1)
            loc = r['loc'].transpose(1, 2, 0).reshape(-1)
            fixtures.append({'cuadro': i, 'estado': r['estado'], 'cls': [round(float(v), 6) for v in cls],
                             'loc': [round(float(v), 5) for v in loc], 'caja': [float(v) for v in r['bbox']],
                             'puntaje': r['score'], 'mejor': r['best']})
    with open(os.path.join(salida, 'referencia.json'), 'w') as f:
        json.dump({'inicio': verdad0, 'ancho': ANCHO, 'alto': ALTO, 'resultados': resultados}, f)
    raiz = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
    with open(os.path.join(raiz, 'tests', 'fixtures', 'nanotrack-referencia.json'), 'w') as f:
        json.dump({'origen': 'scripts/referencia_nanotrack.py (seguidor de Python del autor + ONNX con onnxruntime)',
                   'casos': fixtures}, f, separators=(',', ':'))
    iou = []
    for r in resultados:
        a, b = r['caja'], r['verdad']
        ix = max(0, min(a[0] + a[2], b[0] + b[2]) - max(a[0], b[0]))
        iy = max(0, min(a[1] + a[3], b[1] + b[3]) - max(a[1], b[1]))
        inter = ix * iy
        iou.append(inter / (a[2] * a[3] + b[2] * b[3] - inter))
    print(f'{len(resultados)} cuadros · IoU con la verdad: media {np.mean(iou):.3f}, mínima {np.min(iou):.3f}'
          f' · puntaje medio {np.mean([r["puntaje"] for r in resultados]):.3f}')
    if '--opencv' in sys.argv:
        p = cv2.TrackerNano_Params()
        p.backbone = backbone
        p.neckhead = head
        t = cv2.TrackerNano_create(p)
        t.init(primero, tuple(verdad0))
        dif = []
        for r in resultados:
            f, _ = cuadro(base, r['cuadro'])
            ok, caja = t.update(f)
            dif.append(np.abs(np.array(caja) - np.array(r['caja'])).max())
        print(f'OpenCV TrackerNano vs referencia: diferencia máxima {max(dif):.1f} px, media {np.mean(dif):.1f} px')


if __name__ == '__main__':
    main()
