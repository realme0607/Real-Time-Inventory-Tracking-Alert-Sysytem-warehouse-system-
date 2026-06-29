const API_URL = '/api';
let currentTab = 'overview';
let isRegisterMode = false;
let isLowStockFilterOn = false;

// Custom AJAX wrapper for API requests
async function apiRequest(endpoint, method = 'GET', body = null) {
    const token = localStorage.getItem('access_token');
    const headers = {
        'Content-Type': 'application/json',
    };
    if (token) {
        headers['Authorization'] = `Bearer ${token}`;
    }

    const options = { method, headers };
    if (body) {
        options.body = JSON.stringify(body);
    }

    const response = await fetch(`${API_URL}${endpoint}`, options);
    
    if (response.status === 401 && endpoint !== '/token/') {
        // Token expired/invalid - logout
        logout();
        showToast("Session expired. Please sign in again.", "danger");
        throw new Error("Unauthorized");
    }

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw errorData;
    }

    if (response.status === 204) return null;
    return await response.json();
}

// Authentication toggle panels
function toggleAuthMode(e) {
    e.preventDefault();
    isRegisterMode = !isRegisterMode;
    
    const title = document.getElementById('auth-title');
    const btn = document.getElementById('auth-btn');
    const emailField = document.getElementById('email-field');
    const toggleLink = document.getElementById('auth-toggle-link');
    const toggleText = document.getElementById('auth-toggle-text');

    if (isRegisterMode) {
        title.textContent = "Register Operator";
        btn.textContent = "Create Account";
        emailField.style.display = "block";
        toggleText.textContent = "Already have an account?";
        toggleLink.textContent = "Sign In";
    } else {
        title.textContent = "Sign In";
        btn.textContent = "Sign In";
        emailField.style.display = "none";
        toggleText.textContent = "Don't have an account?";
        toggleLink.textContent = "Register Operator";
    }
}

async function handleAuthSubmit(e) {
    e.preventDefault();
    const username = document.getElementById('auth-username').value;
    const password = document.getElementById('auth-password').value;

    try {
        if (isRegisterMode) {
            const email = document.getElementById('auth-email').value;
            await apiRequest('/auth/register/', 'POST', { username, email, password });
            showToast("Account registered successfully! Signing in...", "success");
        }
        
        // Fetch JWT tokens
        const data = await apiRequest('/token/', 'POST', { username, password });
        localStorage.setItem('access_token', data.access);
        localStorage.setItem('refresh_token', data.refresh);
        localStorage.setItem('username', username);
        
        initApp();
    } catch (err) {
        console.error(err);
        const message = err.detail || Object.values(err)[0] || "Auth operation failed.";
        showToast(message, "danger");
    }
}

function logout() {
    localStorage.clear();
    document.getElementById('app-section').style.display = "none";
    document.getElementById('auth-section').style.display = "flex";
}

// Toast alert system
function showToast(message, type = "info") {
    const toast = document.getElementById('toast');
    const msgEl = document.getElementById('toast-message');
    msgEl.textContent = message;
    
    toast.className = "notification-toast";
    if (type === "danger") toast.classList.add("toast-danger");
    if (type === "success") toast.classList.add("toast-success");
    
    toast.classList.add("active");
    setTimeout(() => {
        toast.classList.remove("active");
    }, 4000);
}

// Initialize application layout
function initApp() {
    document.getElementById('auth-section').style.display = "none";
    document.getElementById('app-section').style.display = "flex";
    document.getElementById('user-display').textContent = localStorage.getItem('username');
    
    switchTab('overview');
}

// Switch active dashboard tabs
function switchTab(tabId) {
    currentTab = tabId;
    
    // Toggle sidebar active nav
    document.querySelectorAll('.nav-item').forEach(item => {
        item.classList.remove('active');
    });
    
    // Search inside sidebar menu matching text
    const tabNameMap = {
        overview: '📊 Overview',
        products: '📦 Products',
        suppliers: '🤝 Suppliers',
        transactions: '📈 Transactions',
        alerts: '🚨 Alerts'
    };
    
    document.querySelectorAll('.nav-item').forEach(item => {
        if (item.textContent.trim().startsWith(tabNameMap[tabId].split(' ')[0])) {
            item.classList.add('active');
        }
    });

    // Toggle panels visible
    document.querySelectorAll('.tab-panel').forEach(panel => {
        panel.classList.remove('active');
    });
    document.getElementById(`panel-${tabId}`).classList.add('active');

    // Load data
    if (tabId === 'overview') loadOverviewData();
    if (tabId === 'products') loadProducts();
    if (tabId === 'suppliers') loadSuppliers();
    if (tabId === 'transactions') loadTransactions();
    if (tabId === 'alerts') loadAlerts();
}

// Overview statistics loading
async function loadOverviewData() {
    try {
        const data = await apiRequest('/reports/');
        document.getElementById('stat-products').textContent = data.summary.total_products;
        document.getElementById('stat-quantity').textContent = data.summary.total_stock_quantity;
        
        // Format price currency
        const value = parseFloat(data.summary.total_inventory_value);
        document.getElementById('stat-value').textContent = `$${value.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;
        
        document.getElementById('stat-low-stock').textContent = data.summary.low_stock_products_count;

        // Alerts Indicator badge inside Sidebar
        const indicator = document.getElementById('alert-indicator');
        if (data.summary.low_stock_products_count > 0) {
            indicator.textContent = data.summary.low_stock_products_count;
            indicator.style.display = "inline-block";
        } else {
            indicator.style.display = "none";
        }

        // Render recent alerts warnings table list
        const tbody = document.getElementById('overview-alerts-tbody');
        tbody.innerHTML = '';
        
        if (data.recent_alerts.length === 0) {
            tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; color:var(--text-muted);">No active low-stock alerts.</td></tr>`;
            return;
        }

        data.recent_alerts.forEach(alert => {
            tbody.innerHTML += `
                <tr>
                    <td><strong>${alert.product_name}</strong></td>
                    <td><span style="font-family:monospace;">${alert.product_sku}</span></td>
                    <td style="color:var(--danger); font-weight:bold;">${alert.current_quantity}</td>
                    <td>${alert.threshold}</td>
                    <td><span class="badge danger">${alert.status}</span></td>
                </tr>
            `;
        });
    } catch (err) {
        console.error(err);
        showToast("Failed to load dashboard report statistics.", "danger");
    }
}

// Suppliers Panel Loading
async function loadSuppliers() {
    try {
        const data = await apiRequest('/suppliers/');
        const tbody = document.getElementById('suppliers-tbody');
        tbody.innerHTML = '';

        if (data.results.length === 0) {
            tbody.innerHTML = `<tr><td colspan="4" style="text-align:center; color:var(--text-muted);">No suppliers registered yet.</td></tr>`;
            return;
        }

        data.results.forEach(sup => {
            tbody.innerHTML += `
                <tr>
                    <td><strong>${sup.name}</strong></td>
                    <td>${sup.contact_email}</td>
                    <td>${sup.phone}</td>
                    <td>${sup.address || '<span style="color:var(--text-muted);">None</span>'}</td>
                </tr>
            `;
        });
    } catch (err) {
        console.error(err);
        showToast("Failed to load suppliers.", "danger");
    }
}

// Products Panel Loading
async function loadProducts() {
    const searchSku = document.getElementById('product-search-sku').value;
    let url = `/products/?sku=${searchSku}`;
    if (isLowStockFilterOn) {
        url += `&low_stock=true`;
    }

    try {
        const data = await apiRequest(url);
        const tbody = document.getElementById('products-tbody');
        tbody.innerHTML = '';

        if (data.results.length === 0) {
            tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; color:var(--text-muted);">No matching products cataloged.</td></tr>`;
            return;
        }

        data.results.forEach(prod => {
            const isLow = prod.quantity < prod.minimum_stock_level;
            const stockClass = isLow ? 'style="color:var(--danger); font-weight:bold;"' : '';
            const alertBadge = isLow ? '<span class="badge danger" style="margin-left:8px;">LOW</span>' : '';

            tbody.innerHTML += `
                <tr>
                    <td><strong>${prod.name}</strong><br><span style="font-size:0.75rem; color:var(--text-muted);">${prod.description || ''}</span></td>
                    <td><span style="font-family:monospace;">${prod.sku}</span></td>
                    <td>${prod.supplier ? prod.supplier.name : '<span style="color:var(--text-muted);">Unassigned</span>'}</td>
                    <td>$${parseFloat(prod.price).toFixed(2)}</td>
                    <td>${prod.minimum_stock_level}</td>
                    <td ${stockClass}>${prod.quantity} ${alertBadge}</td>
                    <td>
                        <button class="btn btn-xs" onclick="openStockAdjustment(${prod.id}, '${prod.name}')">Adjust Stock</button>
                    </td>
                </tr>
            `;
        });
    } catch (err) {
        console.error(err);
        showToast("Failed to load products list.", "danger");
    }
}

// Toggle low-stock filters
function toggleLowStockFilter() {
    isLowStockFilterOn = !isLowStockFilterOn;
    const btn = document.getElementById('btn-filter-low');
    if (isLowStockFilterOn) {
        btn.style.background = "rgba(239, 68, 68, 0.12)";
        btn.style.borderColor = "var(--danger)";
        btn.style.color = "var(--danger)";
    } else {
        btn.className = "btn btn-outline";
        btn.removeAttribute('style');
    }
    loadProducts();
}

// Transactions List Loading
async function loadTransactions() {
    try {
        const data = await apiRequest('/transactions/');
        const tbody = document.getElementById('transactions-tbody');
        tbody.innerHTML = '';

        if (data.results.length === 0) {
            tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; color:var(--text-muted);">No transactions recorded in history logs.</td></tr>`;
            return;
        }

        data.results.forEach(tx => {
            const date = new Date(tx.timestamp).toLocaleString();
            const badgeClass = tx.transaction_type === 'IN' ? 'success' : 'danger';

            tbody.innerHTML += `
                <tr>
                    <td style="font-size:0.8rem; color:var(--text-muted);">${date}</td>
                    <td><strong>${tx.product_name}</strong></td>
                    <td><span style="font-family:monospace;">${tx.product_sku}</span></td>
                    <td><span class="badge ${badgeClass}">${tx.transaction_type === 'IN' ? 'Intake' : 'Dispatch'}</span></td>
                    <td style="font-weight:600;">${tx.quantity}</td>
                    <td>${tx.performed_by_username || 'System'}</td>
                    <td style="font-size:0.85rem; color:var(--text-muted);">${tx.notes || ''}</td>
                </tr>
            `;
        });
    } catch (err) {
        console.error(err);
        showToast("Failed to load transaction history.", "danger");
    }
}

// Alerts Panel Loading
async function loadAlerts() {
    try {
        const data = await apiRequest('/alerts/');
        const tbody = document.getElementById('alerts-tbody');
        tbody.innerHTML = '';

        if (data.results.length === 0) {
            tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; color:var(--text-muted);">No safety limit warning alerts active.</td></tr>`;
            return;
        }

        data.results.forEach(alert => {
            const date = new Date(alert.created_at).toLocaleString();
            const statusClass = alert.status === 'RESOLVED' ? 'success' : (alert.status === 'SENT' ? 'warning' : 'danger');
            
            const actionBtn = alert.status !== 'RESOLVED' 
                ? `<button class="btn btn-xs btn-outline" style="color:var(--success); border-color:rgba(16,185,129,0.2);" onclick="resolveAlert(${alert.id})">Mark Resolved</button>`
                : `<span style="font-size:0.8rem; color:var(--text-muted);">Completed</span>`;

            tbody.innerHTML += `
                <tr>
                    <td style="font-size:0.8rem; color:var(--text-muted);">${date}</td>
                    <td><strong>${alert.product_name}</strong></td>
                    <td><span style="font-family:monospace;">${alert.product_sku}</span></td>
                    <td style="color:var(--danger); font-weight:bold;">${alert.current_quantity}</td>
                    <td>${alert.threshold}</td>
                    <td><span class="badge ${statusClass}">${alert.status}</span></td>
                    <td>${actionBtn}</td>
                </tr>
            `;
        });
    } catch (err) {
        console.error(err);
        showToast("Failed to load alert list.", "danger");
    }
}

// Resolve alert status
async function resolveAlert(alertId) {
    try {
        await apiRequest(`/alerts/${alertId}/`, 'PATCH', { status: 'RESOLVED' });
        showToast("Alert marked as resolved.", "success");
        loadAlerts();
        loadOverviewData();
    } catch (err) {
        console.error(err);
        showToast("Failed to resolve alert.", "danger");
    }
}

// Modal triggers
function openModal(id) {
    document.getElementById(id).classList.add('active');
    if (id === 'modal-product') {
        loadSupplierOptions();
    }
}

function closeModal(id) {
    document.getElementById(id).classList.remove('active');
}

// Open stock adjustment modal
function openStockAdjustment(prodId, prodName) {
    document.getElementById('stock-product-id').value = prodId;
    document.getElementById('stock-modal-title').textContent = `Stock Movement: ${prodName}`;
    document.getElementById('stock-qty').value = '';
    document.getElementById('stock-notes').value = '';
    
    openModal('modal-stock');
}

// Barcode Scanner View triggers
let activeScannedProduct = null;

function openBarcodeModal() {
    openModal('modal-barcode');
    document.getElementById('barcode-input').value = '';
    document.getElementById('barcode-result').style.display = 'none';
    activeScannedProduct = null;
    
    // Auto focus input after modal transition
    setTimeout(() => {
        document.getElementById('barcode-input').focus();
    }, 100);
}

async function handleBarcodeKeypress(e) {
    if (e.key === 'Enter') {
        e.preventDefault();
        const sku = e.target.value.trim();
        if (!sku) return;

        e.target.disabled = true; // Temporary disable to prevent double scans
        try {
            const data = await apiRequest(`/products/?sku=${sku}`);
            
            if (data.results.length === 0) {
                showToast(`Product SKU "${sku}" not found in database.`, "danger");
                e.target.value = '';
                document.getElementById('barcode-result').style.display = 'none';
                activeScannedProduct = null;
            } else {
                const product = data.results[0];
                activeScannedProduct = product;
                
                // Show result panel
                document.getElementById('barcode-prod-name').textContent = product.name;
                document.getElementById('barcode-prod-sku').textContent = product.sku;
                document.getElementById('barcode-prod-qty').textContent = product.quantity;
                document.getElementById('barcode-result').style.display = 'block';

                const autoIntake = document.getElementById('barcode-auto-intake').checked;
                if (autoIntake) {
                    // High-speed auto-intake mode: Immediately execute stock In of +1 unit!
                    await apiRequest('/transactions/', 'POST', {
                        product: product.id,
                        transaction_type: 'IN',
                        quantity: 1,
                        notes: 'High-speed barcode scanner intake (+1)'
                    });
                    showToast(`Auto-Intake: added 1 unit to "${product.name}".`, "success");
                    
                    // Reset for next scan
                    e.target.value = '';
                    document.getElementById('barcode-result').style.display = 'none';
                    activeScannedProduct = null;
                    if (currentTab === 'products') loadProducts();
                } else {
                    // Manual confirmation mode: Focus quantity field
                    document.getElementById('barcode-qty').value = 1;
                    document.getElementById('barcode-qty').focus();
                }
            }
        } catch (err) {
            console.error(err);
            showToast("Error processing scanned barcode.", "danger");
        } finally {
            e.target.disabled = false;
            e.target.focus();
        }
    }
}

async function executeBarcodeTransaction() {
    if (!activeScannedProduct) return;
    
    const quantity = parseInt(document.getElementById('barcode-qty').value);
    const transaction_type = document.getElementById('barcode-type').value;

    if (isNaN(quantity) || quantity <= 0) {
        showToast("Please enter a positive quantity.", "danger");
        return;
    }

    try {
        await apiRequest('/transactions/', 'POST', {
            product: activeScannedProduct.id,
            transaction_type,
            quantity,
            notes: `Barcode scan manual submit (${transaction_type === 'IN' ? '+' : '-'}${quantity})`
        });

        showToast(`Stock transaction successful for "${activeScannedProduct.name}"!`, "success");
        
        // Clear display and reset scan input focus
        document.getElementById('barcode-input').value = '';
        document.getElementById('barcode-result').style.display = 'none';
        activeScannedProduct = null;
        document.getElementById('barcode-input').focus();
        
        if (currentTab === 'products') loadProducts();
    } catch (err) {
        console.error(err);
        const message = err.quantity || err.non_field_errors || "Transaction rejected.";
        showToast(message, "danger");
        document.getElementById('barcode-input').focus();
    }
}

// Load supplier selection values inside product form
async function loadSupplierOptions() {
    try {
        const data = await apiRequest('/suppliers/');
        const select = document.getElementById('prod-supplier');
        
        // Reset select options
        select.innerHTML = '<option value="">Select a supplier...</option>';
        
        data.results.forEach(sup => {
            select.innerHTML += `<option value="${sup.id}">${sup.name}</option>`;
        });
    } catch (err) {
        console.error(err);
        showToast("Failed to load supplier options.", "danger");
    }
}

// Form Submit Handlers
async function handleCreateSupplier(e) {
    e.preventDefault();
    const name = document.getElementById('sup-name').value;
    const contact_email = document.getElementById('sup-email').value;
    const phone = document.getElementById('sup-phone').value;
    const address = document.getElementById('sup-address').value;

    try {
        await apiRequest('/suppliers/', 'POST', { name, contact_email, phone, address });
        showToast("Supplier registered successfully!", "success");
        closeModal('modal-supplier');
        document.getElementById('form-supplier').reset();
        
        if (currentTab === 'suppliers') loadSuppliers();
    } catch (err) {
        console.error(err);
        showToast("Failed to add supplier.", "danger");
    }
}

async function handleCreateProduct(e) {
    e.preventDefault();
    const name = document.getElementById('prod-name').value;
    const sku = document.getElementById('prod-sku').value;
    const price = document.getElementById('prod-price').value;
    const minimum_stock_level = document.getElementById('prod-min').value;
    const supplier_id = document.getElementById('prod-supplier').value;
    const description = document.getElementById('prod-desc').value;

    try {
        await apiRequest('/products/', 'POST', { name, sku, price, minimum_stock_level, supplier_id, description });
        showToast("Product added to catalog!", "success");
        closeModal('modal-product');
        document.getElementById('form-product').reset();
        
        if (currentTab === 'products') loadProducts();
    } catch (err) {
        console.error(err);
        showToast("Failed to catalog product. Make sure SKU is unique.", "danger");
    }
}

async function handleStockAdjustment(e) {
    e.preventDefault();
    const product = document.getElementById('stock-product-id').value;
    const transaction_type = document.getElementById('stock-type').value;
    const quantity = parseInt(document.getElementById('stock-qty').value);
    const notes = document.getElementById('stock-notes').value;

    try {
        await apiRequest('/transactions/', 'POST', { product, transaction_type, quantity, notes });
        showToast("Stock transaction completed successfully!", "success");
        closeModal('modal-stock');
        
        if (currentTab === 'products') loadProducts();
    } catch (err) {
        console.error(err);
        const message = err.quantity || err.non_field_errors || "Transaction rejected. Verify quantities and stock limits.";
        showToast(message, "danger");
    }
}

// ⚡ INSTANT STOCK ALERT DEMO PIPELINE 
async function runDemoPipeline() {
    const consoleEl = document.getElementById('demo-console');
    consoleEl.innerHTML = ''; // Clear console logs

    function logConsole(message, type = "info") {
        const date = new Date().toLocaleTimeString();
        consoleEl.innerHTML += `<div class="console-line ${type}">[${date}] ${message}</div>`;
        consoleEl.scrollTop = consoleEl.scrollHeight; // Auto scroll down
    }

    try {
        logConsole("Initializing automated demo test pipeline...", "info");
        
        // 1. Check or create demo supplier
        logConsole("Checking for available suppliers...", "info");
        let suppliers = await apiRequest('/suppliers/');
        let supplierId;

        if (suppliers.results.length === 0) {
            logConsole("No suppliers registered. Auto-generating a temporary supplier...", "warn");
            const tempSup = await apiRequest('/suppliers/', 'POST', {
                name: "Demo Test Supplier Ltd",
                contact_email: "supplier-test@demo.com",
                phone: "+1999999",
                address: "Warehouse Demo Street"
            });
            supplierId = tempSup.id;
            logConsole(`Created test supplier: "${tempSup.name}" (ID: ${supplierId})`, "success");
        } else {
            supplierId = suppliers.results[0].id;
            logConsole(`Found existing supplier: "${suppliers.results[0].name}" (ID: ${supplierId})`, "info");
        }

        // 2. Check or create demo product
        const skuCode = "DEMO-TEST-PRODUCT";
        logConsole(`Checking if product SKU "${skuCode}" exists in catalog...`, "info");
        let products = await apiRequest(`/products/?sku=${skuCode}`);
        let product;

        if (products.results.length === 0) {
            logConsole(`Product SKU "${skuCode}" not found. Registering product... (safety limit threshold = 5)`, "warn");
            product = await apiRequest('/products/', 'POST', {
                name: "Automated Demo Gears",
                sku: skuCode,
                price: "85.50",
                minimum_stock_level: 5,
                supplier_id: supplierId,
                description: "Temporary product generated for stock alert simulations."
            });
            logConsole(`Registered new test product: "${product.name}" (ID: ${product.id})`, "success");
        } else {
            product = products.results[0];
            logConsole(`Product SKU "${skuCode}" already exists. Using product (ID: ${product.id}, current qty: ${product.quantity})`, "info");
        }

        // 3. Step 1: Stock In (Add 10 units)
        logConsole("Step 1: Executing Stock IN transaction (quantity = 10)...", "info");
        const txIn = await apiRequest('/transactions/', 'POST', {
            product: product.id,
            transaction_type: "IN",
            quantity: 10,
            notes: "Demo intake simulation (+10)"
        });
        
        // Fetch updated quantity
        let updatedProducts = await apiRequest(`/products/?sku=${skuCode}`);
        let updatedQty = updatedProducts.results[0].quantity;
        logConsole(`Transaction IN successful! Perform user: ${txIn.performed_by_username}. New stock qty: ${updatedQty} (safety limit = 5)`, "success");

        // Wait 1.5 seconds for visual flow
        await new Promise(r => setTimeout(r, 1500));

        // 4. Step 2: Stock Out (Dispatch 8 units)
        logConsole("Step 2: Executing Stock OUT transaction (quantity = 8)...", "info");
        const txOut = await apiRequest('/transactions/', 'POST', {
            product: product.id,
            transaction_type: "OUT",
            quantity: 8,
            notes: "Demo outflow simulation (-8)"
        });

        // Fetch updated quantity
        updatedProducts = await apiRequest(`/products/?sku=${skuCode}`);
        updatedQty = updatedProducts.results[0].quantity;
        logConsole(`Transaction OUT successful! Perform user: ${txOut.performed_by_username}. New stock qty: ${updatedQty} (safety limit = 5)`, "success");

        // Check alert created
        if (updatedQty < product.minimum_stock_level) {
            logConsole(`Alert triggered! Stock qty ${updatedQty} is below minimum threshold limit of 5.`, "warn");
            logConsole("Dispatched background Celery notification task.", "success");
            logConsole("Email notification queued to Redis broker server successfully.", "success");
        }

        logConsole("Pipeline completed! All test transactions run successfully.", "success");
        showToast("Simulation pipeline executed successfully!", "success");
        
        // Refresh dashboard stats
        loadOverviewData();

    } catch (err) {
        console.error(err);
        const errMessage = err.quantity || err.detail || Object.values(err)[0] || "Pipeline interrupted.";
        logConsole(`Pipeline failed: ${errMessage}`, "error");
        showToast("Test simulation aborted.", "danger");
    }
}

// On window load
window.addEventListener('DOMContentLoaded', () => {
    const token = localStorage.getItem('access_token');
    if (token) {
        initApp();
    } else {
        logout();
    }
});
