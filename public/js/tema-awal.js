// Dipasang paling awal (sebelum halaman digambar) supaya tema yang dipilih langsung tampil, tanpa kedip.
try { document.documentElement.dataset.tema = localStorage.getItem('dpo_tema') || 'aurora'; } catch (e) { document.documentElement.dataset.tema = 'aurora'; }
