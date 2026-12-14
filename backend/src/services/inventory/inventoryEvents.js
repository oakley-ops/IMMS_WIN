const clients = new Set();

const addClient = (res) => {
  clients.add(res);
};

const removeClient = (res) => {
  clients.delete(res);
};

// Helper function to notify clients of inventory changes
const notifyInventoryChange = () => {
  const payload = { type: 'inventory_change', timestamp: new Date().toISOString() };
  const data = JSON.stringify(payload);
  // Notify SSE clients connected to /events
  clients.forEach(client => {
    client.write(`data: ${data}\n\n`);
  });
  // Notify Socket.io clients (e.g. the dashboard) so inventory alerts refresh in real time
  if (global.io) {
    global.io.emit('stock-update', payload);
  }
};

module.exports = { addClient, removeClient, notifyInventoryChange };
