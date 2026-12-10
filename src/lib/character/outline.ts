import { BackSide, Color, DoubleSide, Mesh, ShaderMaterial, type Material, type Object3D } from 'three';

/**
 * Inverted-hull outline: a back-face-only copy of each mesh, pushed out along
 * its normals in view space so the line keeps one width whatever the mesh's
 * scale.
 */
export function outlineMaterial(color = '#3b2f2f', thickness = 0.0065): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { color: { value: new Color(color) }, thickness: { value: thickness } },
    vertexShader: /* glsl */ `
      uniform float thickness;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec3 n = normalize(normalMatrix * normal);
        mv.xyz += n * thickness;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 color;
      void main() {
        gl_FragColor = vec4(color, 1.0);
      }
    `,
    side: BackSide,
  });
}

let shared: ShaderMaterial | undefined;

/** The default outline material, shared by every character. */
export function defaultOutline(): ShaderMaterial {
  shared ??= outlineMaterial();
  return shared;
}

function wantsOutline(material: Material | Material[]): boolean {
  const list = Array.isArray(material) ? material : [material];
  // Open, double-sided shells would show the hull through their openings.
  return list.every((m) => m.side !== DoubleSide && !m.transparent);
}

/**
 * Adds an outline child to every mesh under `root`, skipping any subtree whose
 * group sets `userData.noOutline`. Safe to call repeatedly: meshes that already
 * have an outline are left alone. The hull follows its mesh's geometry even
 * when Threlte swaps the geometry for new args.
 *
 * Returns how many outlines were added.
 */
export function addOutlines(root: Object3D, material: ShaderMaterial = defaultOutline()): number {
  let added = 0;
  const visit = (node: Object3D) => {
    if (node.userData.noOutline || node.userData.isOutline) return;
    if (node instanceof Mesh && !node.userData.outlined && wantsOutline(node.material)) {
      const source = node;
      const hull = new Mesh(source.geometry, material);
      Object.defineProperty(hull, 'geometry', { get: () => source.geometry, configurable: true });
      hull.userData.isOutline = true;
      hull.castShadow = false;
      hull.receiveShadow = false;
      hull.raycast = () => {};
      source.add(hull);
      source.userData.outlined = true;
      added++;
    }
    for (const child of node.children) visit(child);
  };
  visit(root);
  return added;
}
