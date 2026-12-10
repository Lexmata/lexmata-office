<script lang="ts">
  import { Canvas } from '@threlte/core';
  import { NoToneMapping, PCFShadowMap } from 'three';
  import Scene from './lib/office/Scene.svelte';
</script>

<!-- Tone mapping would desaturate the pastel toon palette. -->
<Canvas shadows={PCFShadowMap} toneMapping={NoToneMapping}>
  <Scene />
</Canvas>
