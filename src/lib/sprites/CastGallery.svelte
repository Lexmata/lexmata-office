<script lang="ts">
  import { CAST } from './cast';
  import { FRAMES } from './frames';
</script>

<main>
  <h1>Cast <small>{CAST.length} characters · {FRAMES.length} frames each</small></h1>
  {#if CAST.length === 0}
    <p>No sprites yet. Generate sheets and run <code>node scripts/sprites/build.mjs</code>.</p>
  {/if}
  {#each CAST as member (member.id)}
    <section>
      <h2>{member.name} <small>{member.kind}</small></h2>
      <div class="frames">
        {#each FRAMES as name (name)}
          <figure>
            <img src={member.frames[name].url} alt={`${member.name} ${name}`} />
            <figcaption>{name}</figcaption>
          </figure>
        {/each}
      </div>
    </section>
  {/each}
</main>

<style>
  main {
    height: 100%;
    overflow: auto;
    padding: 16px 24px;
    box-sizing: border-box;
    font: 14px system-ui, sans-serif;
    color: #4a3c30;
  }
  h1,
  h2 {
    margin: 12px 0 6px;
  }
  small {
    font-weight: 400;
    color: #8a7866;
  }
  .frames {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  figure {
    margin: 0;
    padding: 6px;
    border-radius: 10px;
    background: repeating-conic-gradient(#efe6da 0 25%, #f9f4ee 0 50%) 0 0 / 16px 16px;
    text-align: center;
  }
  img {
    height: 120px;
    display: block;
    margin: 0 auto;
  }
  figcaption {
    font-size: 11px;
    color: #8a7866;
  }
</style>
