export const PLAN_COLORS = { technician: "#38BDF8", supervisor: "#8B5CF6", contractor: "#E83FB0" };
export const PLANS = [
  { id: "technician", name: "Technician", price: "9.99",  limit: 5,    storesNote: "Up to 5 stores",  blurb: "For the solo tech running a route." },
  { id: "supervisor", name: "Supervisor", price: "24.99", limit: 15,   storesNote: "Up to 15 stores", blurb: "For leads covering a bigger territory.", popular: true },
  { id: "contractor", name: "Contractor", price: "50",    limit: null, storesNote: "Unlimited stores", blurb: "For fleets and service contractors." },
];
export const planById = (id) => PLANS.find((p) => p.id === id);
