#!/usr/bin/env python3
"""
Convierte los modelos ONNX de NanoTrack V2 (HonglinChu/SiamTrackers, Apache 2.0)
a un formato liviano que corre con el TF.js que ya usa la app (js/dron-nanotrack.js).

Salida, en backend/public/libs/nanotrack/:
  nanotrack.json        lista de operaciones de cada red (backbone y head) y dónde
                        está cada peso adentro del .bin
  nanotrack-pesos.bin   todos los pesos en float16 (little endian)

Qué hace con los pesos:
  - Conv normal:   [O, I, kh, kw] (ONNX)  ->  [kh, kw, I, O] (tf.conv2d, NHWC)
  - Conv por canal (group = canales): [C, 1, kh, kw] -> [kh, kw, C, 1] (tf.depthwiseConv2d)
  - Gemm con transB: B [N, K] -> [K, N]
  - La primera Conv del backbone recibe BGR en el original; acá se invierte el eje de
    entrada para que la app le pase la imagen en RGB tal cual sale del lienzo.
  - Conv seguida de Relu o de Clip(0, 6) se junta en una sola operación (tf.fused).

Uso (necesita onnx y numpy):
  python scripts/convertir_nanotrack.py backbone.onnx head.onnx [carpeta_salida]
"""
import json
import os
import sys

import numpy as np
import onnx
from onnx import numpy_helper


def atributos(nodo):
    return {a.name: onnx.helper.get_attribute_value(a) for a in nodo.attribute}


class Pesos:
    """Junta los pesos en un solo buffer float16 y recuerda dónde quedó cada uno."""

    def __init__(self):
        self.partes = []
        self.desplazamiento = 0  # en cantidad de números

    def agregar(self, arreglo):
        a = np.ascontiguousarray(arreglo, dtype=np.float32)
        h = a.astype(np.float16)
        if not np.all(np.isfinite(h)):
            raise SystemExit('Un peso no entra en float16.')
        info = {'inicio': self.desplazamiento, 'forma': list(a.shape)}
        self.partes.append(h.reshape(-1))
        self.desplazamiento += a.size
        return info

    def bytes(self):
        return np.concatenate(self.partes).astype('<f2').tobytes()


def convertir_red(ruta, pesos, entrada_rgb=False):
    modelo = onnx.load(ruta)
    g = modelo.graph
    inic = {i.name: numpy_helper.to_array(i) for i in g.initializer}
    for n in g.node:
        if n.op_type == 'Constant':
            inic[n.output[0]] = numpy_helper.to_array(n.attribute[0].t)

    consumidores = {}
    for n in g.node:
        for e in n.input:
            consumidores.setdefault(e, []).append(n)

    salidas_red = {o.name for o in g.output}
    ops = []
    saltear = set()
    primera_conv = True
    for n in g.node:
        if id(n) in saltear or n.op_type == 'Constant':
            continue
        a = atributos(n)
        t = n.op_type
        if t == 'Conv':
            w = inic[n.input[1]]
            b = inic[n.input[2]] if len(n.input) > 2 and n.input[2] else np.zeros(w.shape[0], np.float32)
            grupo = a.get('group', 1)
            if a.get('dilations', [1, 1]) != [1, 1]:
                raise SystemExit('Conv con dilatación: no soportada.')
            if entrada_rgb and primera_conv:
                if w.shape[1] != 3:
                    raise SystemExit('La primera Conv no recibe 3 canales.')
                w = w[:, ::-1, :, :]
            primera_conv = False
            if grupo == 1:
                filtro = np.transpose(w, (2, 3, 1, 0))
                tipo = 'conv'
            elif grupo == w.shape[0] and w.shape[1] == 1:
                filtro = np.transpose(w, (2, 3, 0, 1))
                tipo = 'dw'
            else:
                raise SystemExit('Conv agrupada no soportada.')
            op = {
                'op': tipo, 'entrada': n.input[0], 'salida': n.output[0],
                'w': pesos.agregar(filtro), 'b': pesos.agregar(b),
                'paso': a.get('strides', [1, 1]), 'pads': a.get('pads', [0, 0, 0, 0]),
                'act': None,
            }
            # Juntar con la activación que sigue, si nadie más usa la salida.
            usos = consumidores.get(n.output[0], [])
            if len(usos) == 1 and n.output[0] not in salidas_red:
                sig = usos[0]
                if sig.op_type == 'Relu':
                    op['act'] = 'relu'
                elif sig.op_type == 'Clip':
                    lo = float(inic[sig.input[1]]) if len(sig.input) > 1 and sig.input[1] else None
                    hi = float(inic[sig.input[2]]) if len(sig.input) > 2 and sig.input[2] else None
                    if lo == 0.0 and hi == 6.0:
                        op['act'] = 'relu6'
                if op['act']:
                    op['salida'] = sig.output[0]
                    saltear.add(id(sig))
            ops.append(op)
        elif t in ('Relu', 'HardSwish', 'Sigmoid', 'Exp', 'GlobalAveragePool'):
            ops.append({'op': t, 'entrada': n.input[0], 'salida': n.output[0]})
        elif t == 'HardSigmoid':
            ops.append({'op': t, 'entrada': n.input[0], 'salida': n.output[0],
                        'alfa': a.get('alpha', 0.2), 'beta': a.get('beta', 0.5)})
        elif t == 'Clip':
            lo = float(inic[n.input[1]]) if len(n.input) > 1 and n.input[1] else -3.4e38
            hi = float(inic[n.input[2]]) if len(n.input) > 2 and n.input[2] else 3.4e38
            ops.append({'op': 'Clip', 'entrada': n.input[0], 'salida': n.output[0], 'min': lo, 'max': hi})
        elif t == 'Reshape':
            ops.append({'op': 'Reshape', 'entrada': n.input[0], 'salida': n.output[0],
                        'forma': [int(v) for v in inic[n.input[1]].tolist()]})
        elif t == 'Transpose':
            ops.append({'op': 'Transpose', 'entrada': n.input[0], 'salida': n.output[0], 'perm': a['perm']})
        elif t in ('Mul', 'Add', 'MatMul'):
            if any(e in inic for e in n.input):
                raise SystemExit(f'{t} con constante: no soportado.')
            ops.append({'op': t, 'entradas': list(n.input), 'salida': n.output[0]})
        elif t == 'Gemm':
            if a.get('alpha', 1.0) != 1.0 or a.get('beta', 1.0) != 1.0 or a.get('transA', 0):
                raise SystemExit('Gemm con alpha, beta o transA: no soportado.')
            bmat = inic[n.input[1]]
            if a.get('transB', 0):
                bmat = bmat.T
            ops.append({'op': 'Gemm', 'entrada': n.input[0], 'salida': n.output[0],
                        'w': pesos.agregar(bmat), 'b': pesos.agregar(inic[n.input[2]])})
        else:
            raise SystemExit(f'Operación no soportada: {t}')

    def forma(v):
        return [d.dim_value for d in v.type.tensor_type.shape.dim]

    return {
        'entradas': [{'nombre': i.name, 'forma': forma(i)} for i in g.input if i.name not in inic],
        'salidas': [{'nombre': o.name, 'forma': forma(o)} for o in g.output],
        'ops': ops,
    }


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(1)
    salida = sys.argv[3] if len(sys.argv) > 3 else os.path.join(
        os.path.dirname(__file__), '..', 'backend', 'public', 'libs', 'nanotrack')
    os.makedirs(salida, exist_ok=True)
    pesos = Pesos()
    datos = {
        'version': 'NanoTrack V2 (HonglinChu/SiamTrackers, Apache 2.0)',
        'formato': 'Tensores 4D en NHWC; pesos en float16; la imagen de entrada va en RGB, 0 a 255.',
        'pesos': 'nanotrack-pesos.bin',
        'backbone': convertir_red(sys.argv[1], pesos, entrada_rgb=True),
        'head': convertir_red(sys.argv[2], pesos),
    }
    datos['cantidadPesos'] = pesos.desplazamiento
    with open(os.path.join(salida, 'nanotrack-pesos.bin'), 'wb') as f:
        f.write(pesos.bytes())
    with open(os.path.join(salida, 'nanotrack.json'), 'w', encoding='utf-8') as f:
        json.dump(datos, f, ensure_ascii=False, separators=(',', ':'))
    print(f'{pesos.desplazamiento} pesos, {len(datos["backbone"]["ops"])} + {len(datos["head"]["ops"])} operaciones.')


if __name__ == '__main__':
    main()
