let difficulty = 3;
let blockchain = [];
let mempool = [];
const MINING_REWARD = 10;

let INITIAL_BALANCES = {
  Alice: 100,
  Bob: 50,
  Miner: 0
};

async function sha275(message) {
  const msgBuffer = new TextEncoder().encode(message);
  const hashBuffer = await crypto.subtle.digest('SHA-512', msgBuffer);
  const fullBytes = new Uint8Array(hashBuffer);

  const bytes275 = fullBytes.slice(0, 35);
  bytes275[34] = bytes275[34] & 0b11100000;

  const hex = Array.from(bytes275)
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
  return hex.slice(0, 69);
}

async function calculateBlockHash(block) {
  const payload = `${block.index}|${block.timestamp}|${block.data}|${block.previousHash}|${block.nonce}`;
  return await sha275(payload);
}

async function mineBlock(block, onProgress) {
  const target = '0'.repeat(difficulty);
  block.nonce = 0;

  while (true) {
    block.hash = await calculateBlockHash(block);
    if (block.hash.startsWith(target)) return block;
    block.nonce++;

    if (block.nonce % 300 === 0 && onProgress) {
      onProgress(block.nonce, block.hash);
    }
  }
}

async function validateChain() {
  const target = '0'.repeat(difficulty);
  let chainBroken = false;
  const genesisPrev = '0'.repeat(69);

  for (let i = 0; i < blockchain.length; i++) {
    const block = blockchain[i];
    block.hash = await calculateBlockHash(block);

    const expectedPrev = i === 0 ? genesisPrev : blockchain[i - 1].hash;
    const prevMatches = block.previousHash === expectedPrev;
    const meetsDifficulty = block.hash.startsWith(target);

    if (chainBroken || !prevMatches || !meetsDifficulty) {
      block.isValid = false;
      chainBroken = true;
    } else {
      block.isValid = true;
    }
  }

  updateChainUI();
  renderWallets();
}

function getConfirmedBalances() {
  const balances = { ...INITIAL_BALANCES };

  for (const block of blockchain) {
    if (!block.isValid) break;
    try {
      const txs = JSON.parse(block.data);
      if (Array.isArray(txs)) {
        for (const tx of txs) {
          if (tx.from !== 'SYSTEM' && balances[tx.from] !== undefined) {
            balances[tx.from] -= tx.amount;
          }
          if (balances[tx.to] !== undefined) {
            balances[tx.to] += tx.amount;
          }
        }
      }
    } catch {}
  }
  return balances;
}

function getAvailableBalance(user) {
  const confirmed = getConfirmedBalances()[user] || 0;
  const pendingOutgoing = mempool
    .filter(tx => tx.from === user)
    .reduce((sum, tx) => sum + tx.amount, 0);
  return confirmed - pendingOutgoing;
}

function updateWalletDropdowns() {
  const fromSelect = document.getElementById('tx-from');
  const toSelect = document.getElementById('tx-to');
  
  const currentFrom = fromSelect.value;
  const currentTo = toSelect.value;

  fromSelect.innerHTML = '';
  toSelect.innerHTML = '';

  Object.keys(INITIAL_BALANCES).forEach((user) => {
    fromSelect.add(new Option(user, user, false, user === currentFrom));
    toSelect.add(new Option(user, user, false, user === currentTo));
  });
}

function handleNewWallet(e) {
  e.preventDefault();
  const nameInput = document.getElementById('new-wallet-name');
  const balanceInput = document.getElementById('new-wallet-balance');
  
  const clientName = nameInput.value.trim();
  const initialBalance = Number(balanceInput.value);

  if (!clientName) return;

  if (INITIAL_BALANCES[clientName] !== undefined) {
    alert('A wallet with this name already exists!');
    return;
  }

  INITIAL_BALANCES[clientName] = initialBalance;

  nameInput.value = '';
  updateWalletDropdowns();
  renderWallets();
}

function deleteWallet(username) {
  if (username === 'Miner') {
    alert('You cannot delete the default Miner account.');
    return;
  }

  delete INITIAL_BALANCES[username];
  updateWalletDropdowns();
  renderWallets();
}

function handleNewTransaction(e) {
  e.preventDefault();
  const from = document.getElementById('tx-from').value;
  const to = document.getElementById('tx-to').value;
  const amount = Number(document.getElementById('tx-amount').value);
  const errorEl = document.getElementById('tx-error');

  errorEl.textContent = '';

  if (from === to) {
    errorEl.textContent = 'Sender and recipient cannot be the same wallet.';
    return;
  }
  if (amount <= 0 || Number.isNaN(amount)) {
    errorEl.textContent = 'Enter a valid positive amount.';
    return;
  }

  const available = getAvailableBalance(from);
  if (amount > available) {
    errorEl.textContent = `Insufficient funds! ${from} only has ${available} coins available.`;
    return;
  }

  mempool.push({ from, to, amount, timestamp: Date.now() });
  document.getElementById('tx-amount').value = '';
  renderMempool();
  renderWallets();
}

async function minePendingTransactions() {
  const btn = document.getElementById('mine-mempool-btn');
  btn.disabled = true;
  btn.textContent = '⛏️ Mining Block...';

  const blockTransactions = [
    { from: 'SYSTEM', to: 'Miner', amount: MINING_REWARD },
    ...mempool
  ];

  const prevBlock = blockchain[blockchain.length - 1];
  const newBlock = {
    index: blockchain.length,
    timestamp: Date.now(),
    data: JSON.stringify(blockTransactions, null, 2),
    previousHash: prevBlock.hash,
    nonce: 0,
    hash: '',
    isValid: true
  };

  await mineBlock(newBlock, (nonce) => {
    btn.textContent = `⛏️ Mining... (Nonce: ${nonce})`;
  });

  blockchain.push(newBlock);
  mempool = [];

  renderMempool();
  renderBlockchain();
  await validateChain();

  btn.disabled = false;
  btn.textContent = '⛏️ Mine Pending Transactions';
}

function renderWallets() {
  const container = document.getElementById('wallet-list');
  const confirmed = getConfirmedBalances();
  container.innerHTML = '';

  Object.keys(INITIAL_BALANCES).forEach(user => {
    const avail = getAvailableBalance(user);
    const card = document.createElement('div');
    card.className = 'wallet-card';
    
    const canDelete = user !== 'Miner';

    card.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: flex-start;">
        <div>
          <strong>${user}</strong><br/>
          <span>${confirmed[user]} COINS</span>
          ${avail !== confirmed[user] ? `<br/><small style="color:#fbbf24">(${avail} avail)</small>` : ''}
        </div>
        ${canDelete ? `<button onclick="deleteWallet('${user}')" style="background:#ef4444; border:none; color:white; padding:2px 6px; font-size:11px; border-radius:4px; cursor:pointer;">✕</button>` : ''}
      </div>
    `;
    container.appendChild(card);
  });
}

function renderMempool() {
  const list = document.getElementById('mempool-list');
  const count = document.getElementById('mempool-count');
  count.textContent = mempool.length;
  list.innerHTML = '';

  if (mempool.length === 0) {
    list.innerHTML = '<li style="color:#94a3b8">No pending transactions.</li>';
    return;
  }

  mempool.forEach(tx => {
    const li = document.createElement('li');
    li.textContent = `${tx.from} → ${tx.to}: ${tx.amount} COINS`;
    list.appendChild(li);
  });
}

function renderBlockchain() {
  const container = document.getElementById('blockchain-container');
  container.innerHTML = '';

  blockchain.forEach((block, idx) => {
    const card = document.createElement('div');
    card.className = `block-card ${block.isValid ? '' : 'invalid'}`;
    card.id = `block-card-${idx}`;

    card.innerHTML = `
      <h3>Block #${block.index} ${idx === 0 ? '(Genesis)' : ''}</h3>
      <div class="field">
        <label>Transactions / Payload (Edit to test tampering)</label>
        <textarea rows="4" data-idx="${idx}">${block.data}</textarea>
      </div>
      <div class="field">
        <label>Nonce</label>
        <input type="text" id="nonce-${idx}" value="${block.nonce}" readonly />
      </div>
      <div class="field">
        <label>Previous 275-Bit Hash</label>
        <div class="hash-box" id="prev-${idx}">${block.previousHash}</div>
      </div>
      <div class="field">
        <label>Block 275-Bit Hash</label>
        <div class="hash-box" id="hash-${idx}">${block.hash}</div>
      </div>
      <button class="re-mine-btn" data-idx="${idx}">⛏️ Re-Mine Block</button>
    `;

    container.appendChild(card);
  });

  document.querySelectorAll('textarea').forEach(textarea => {
    textarea.addEventListener('input', async (e) => {
      const idx = Number(e.target.dataset.idx);
      blockchain[idx].data = e.target.value;
      await validateChain();
    });
  });

  document.querySelectorAll('.re-mine-btn').forEach(btn => {
    btn.addEventListener('click', async (e) => {
      const idx = Number(e.target.dataset.idx);
      e.target.disabled = true;
      e.target.textContent = 'Mining...';

      if (idx > 0) {
        blockchain[idx].previousHash = blockchain[idx - 1].hash;
      }

      await mineBlock(blockchain[idx], (nonce, hash) => {
        document.getElementById(`nonce-${idx}`).value = nonce;
        document.getElementById(`hash-${idx}`).textContent = hash;
      });

      await validateChain();
      e.target.disabled = false;
      e.target.textContent = '⛏️ Re-Mine Block';
    });
  });
}

function updateChainUI() {
  const allValid = blockchain.every(b => b.isValid);
  const badge = document.getElementById('chain-status');
  badge.textContent = allValid ? 'Chain Valid ✓' : 'Chain Compromised ✗';
  badge.className = `badge ${allValid ? 'valid' : 'invalid'}`;

  blockchain.forEach((block, idx) => {
    const card = document.getElementById(`block-card-${idx}`);
    if (!card) return;
    card.className = `block-card ${block.isValid ? '' : 'invalid'}`;
    document.getElementById(`hash-${idx}`).textContent = block.hash;
    document.getElementById(`nonce-${idx}`).value = block.nonce;
    document.getElementById(`prev-${idx}`).textContent = block.previousHash;
  });
}

async function init() {
  updateWalletDropdowns();

  const genesis = {
    index: 0,
    timestamp: Date.now(),
    data: JSON.stringify([{ from: 'SYSTEM', to: 'Genesis', amount: 0 }], null, 2),
    previousHash: '0'.repeat(69),
    nonce: 0,
    hash: '',
    isValid: true
  };

  await mineBlock(genesis);
  blockchain.push(genesis);

  renderWallets();
  renderMempool();
  renderBlockchain();

  document.getElementById('wallet-form').addEventListener('submit', handleNewWallet);
  document.getElementById('tx-form').addEventListener('submit', handleNewTransaction);
  document.getElementById('mine-mempool-btn').addEventListener('click', minePendingTransactions);
  document.getElementById('difficulty').addEventListener('change', async (e) => {
    difficulty = Number(e.target.value);
    await validateChain();
  });
}

init();
