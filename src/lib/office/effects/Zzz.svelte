<script lang="ts">
  import { HTML } from '@threlte/extras';

  type Props = { position?: [number, number, number] };

  let { position = [0, 0, 0] }: Props = $props();
</script>

<HTML {position} center pointerEvents="none">
  <div class="zzz"><span>z</span><span>z</span><span>Z</span></div>
</HTML>

<style>
  .zzz {
    font: 700 14px system-ui, sans-serif;
    color: #7a8ab8;
    display: flex;
    gap: 2px;
  }
  span {
    animation: float 2.4s ease-in-out infinite;
  }
  span:nth-child(2) {
    animation-delay: 0.4s;
    font-size: 16px;
  }
  span:nth-child(3) {
    animation-delay: 0.8s;
    font-size: 19px;
  }
  @keyframes float {
    0%,
    100% {
      transform: translateY(0);
      opacity: 0.35;
    }
    50% {
      transform: translateY(-8px);
      opacity: 1;
    }
  }
</style>
