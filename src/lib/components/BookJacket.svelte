<script lang="ts">
	let { name }: { name: string } = $props();
	const hue = $derived(Array.from(name).reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 0));
</script>

<span class="jacket" style:--hue={hue} aria-hidden="true">
	<span class="frame"><span class="lettering">{name}</span></span>
</span>

<style>
	.jacket {
		position: absolute;
		inset: 0;
		display: grid;
		container-type: inline-size;
		background:
			linear-gradient(90deg, #0003, transparent 4%, #fff2 5%, #0002 7%, transparent 9%),
			hsl(var(--hue) 37% 25%);
		color: #fff4d8;
		border-radius: inherit;
	}
	.frame {
		display: grid;
		place-items: center;
		margin: 12% 9% 12% 13%;
		border: 1px solid currentColor;
		grid-template-rows: 1fr auto 1fr;
		min-inline-size: 0;
		min-block-size: 0;
		overflow: hidden;
	}
	.frame::before,
	.frame::after {
		content: '';
		inline-size: 10cqi;
		aspect-ratio: 1;
		border: 1px solid currentColor;
		transform: rotate(45deg);
	}
	.lettering {
		padding: 0 4cqi;
		font: 600 12cqi/1.1 var(--ohara-serif);
		text-align: center;
		text-wrap: balance;
		overflow-wrap: anywhere;
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 5;
		line-clamp: 5;
		overflow: hidden;
	}
</style>
