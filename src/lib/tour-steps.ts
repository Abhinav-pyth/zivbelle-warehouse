export interface TourStep {
  target: string;
  title: string;
  content: string;
}

export const TOUR_STEPS: TourStep[] = [
  {
    target: '[data-tour="dashboard-header"]',
    title: 'Welcome to your Dashboard',
    content: 'This is your command center. See live warehouse position, today\'s workload, and stock movement trends at a glance.',
  },
  {
    target: '[data-tour="sidebar-nav"]',
    title: 'Navigate with the Sidebar',
    content: 'Use the sidebar to move between products, orders, inventory, reports, and settings.',
  },
  {
    target: '[data-tour="menu-products"]',
    title: 'Manage Products',
    content: 'Add products, variants, barcodes, and manage your catalog here.',
  },
  {
    target: '[data-tour="menu-orders"]',
    title: 'Create & Track Orders',
    content: 'Create sales orders, pick, pack, and ship them from here.',
  },
  {
    target: '[data-tour="menu-reports"]',
    title: 'View Reports',
    content: 'Access GST summaries, sales reports, and financial data here.',
  },
];