import { BoxGeometry, BufferGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, SphereGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { addOutlines } from './outline';

describe('addOutlines', () => {
  it('outlines meshes once and skips opted-out subtrees and open shells', () => {
    const root = new Group();
    const body = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
    const face = new Group();
    face.userData.noOutline = true;
    face.add(new Mesh(new BoxGeometry(), new MeshBasicMaterial()));
    const shell = new Mesh(new BoxGeometry(), new MeshBasicMaterial({ side: DoubleSide }));
    root.add(body, face, shell);

    expect(addOutlines(root)).toBe(1);
    expect(addOutlines(root)).toBe(0);
    expect(body.children).toHaveLength(1);
    expect(face.children[0]!.children).toHaveLength(0);
    expect(shell.children).toHaveLength(0);
  });

  it('follows the source mesh when its geometry is replaced', () => {
    const mesh = new Mesh<BufferGeometry>(new BoxGeometry(), new MeshBasicMaterial());
    addOutlines(mesh);
    const hull = mesh.children[0] as Mesh;
    const next = new SphereGeometry();
    mesh.geometry = next;
    expect(hull.geometry).toBe(next);
  });
});
