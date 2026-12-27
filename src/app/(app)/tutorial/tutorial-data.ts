export interface TutorialStep {
  id: string;
  title: string;
  icon: string;
  sections: {
    heading: string;
    content: string[];
  }[];
}

export interface FaqItem {
  question: string;
  answer: string;
}

export const TUTORIAL_STEPS: TutorialStep[] = [
  {
    id: 'signin',
    title: 'Sign in',
    icon: '🔐',
    sections: [
      {
        heading: 'How to sign in',
        content: [
          'Open your browser and go to the app URL (for example, http://127.0.0.1:3000).',
          'Enter your email and password on the login page.',
          'Click Sign in.',
          'To change your password, click your name in the top-right corner, then click Password.',
        ],
      },
      {
        heading: 'Roles',
        content: [
          'Administrator — full access. Can manage users, settings, integrations, edit SKUs, and approve stock counts.',
          'Warehouse Manager — can write products, variants, stock in/out, adjustments, purchases, orders, and returns. Cannot manage users or settings.',
          'Warehouse Staff — can read products, inventory, orders, returns, shipping, and reports. Can do stock in/out, pick/pack, create stock counts, receive returns, upload shipping PDFs, and generate barcodes.',
        ],
      },
    ],
  },
  {
    id: 'dashboard',
    title: 'Dashboard',
    icon: '📊',
    sections: [
      {
        heading: 'What the Dashboard shows',
        content: [
          'Inventory metrics — active products, variants, total SKUs, physical stock, available stock, reserved stock.',
          'Operations metrics — today\'s orders, pending picking, pending packing, orders shipped, low stock SKUs, out-of-stock SKUs, returns pending inspection.',
          'Low stock and reorder suggestions — SKUs at or below reorder level with suggested reorder quantity.',
          'Stuck orders — orders waiting in picking, packing, or dispatch longer than expected.',
          'Orders by day — chart of order count and order value.',
          'Sales by category — pie chart of revenue by category.',
          'Inventory by category — bar chart of on-hand and available units.',
          'Fast-moving and slow-moving products — top and bottom products by units sold.',
        ],
      },
      {
        heading: 'Date filter',
        content: [
          'Use the From and To date pickers at the top.',
          'Click Apply to refresh the numbers.',
          'Or click Today, 7 days, or 30 days for quick filters.',
        ],
      },
    ],
  },
  {
    id: 'search',
    title: 'Search',
    icon: '🔍',
    sections: [
      {
        heading: 'How to search',
        content: [
          'Press Ctrl+K or click the Search button in the top right.',
          'Type at least 2 characters.',
          'Results appear grouped by category: products, SKUs, orders, contacts, and documents.',
          'Click a result to open it.',
        ],
      },
    ],
  },
  {
    id: 'products',
    title: 'Manage products',
    icon: '📦',
    sections: [
      {
        heading: 'Create a product',
        content: [
          'Go to Products in the sidebar.',
          'Click Create product.',
          'Enter the product name, category, and manufacturer.',
          'Click Save.',
        ],
      },
      {
        heading: 'Create a variant (SKU)',
        content: [
          'Go to Product Variants in the sidebar.',
          'Click Create variant.',
          'Select the product, colour, and size.',
          'Enter opening stock and reorder level.',
          'Click Save. The system generates a SKU automatically.',
        ],
      },
      {
        heading: 'Generate barcode labels',
        content: [
          'Go to Barcode Generator in the sidebar.',
          'Select the variants you need labels for.',
          'Click Print labels.',
          'In the printer dialog, choose the H30CPro printer, set Scale to 100% / Actual size, and set Margins to None.',
          'Print one label first and measure with a ruler. Adjust if bars are clipped.',
        ],
      },
      {
        heading: 'Scan a barcode',
        content: [
          'Go to Barcode Scanner in the sidebar.',
          'Scan or type the barcode.',
          'The app shows the matching variant details.',
        ],
      },
    ],
  },
  {
    id: 'inventory',
    title: 'Manage inventory',
    icon: '🏭',
    sections: [
      {
        heading: 'Receive stock (Stock In)',
        content: [
          'Go to Purchase / Stock In in the sidebar.',
          'Click Create stock-in.',
          'Select the supplier and add line items (variant, quantity, cost).',
          'Click Save. Stock is added to inventory.',
        ],
      },
      {
        heading: 'Adjust stock',
        content: [
          'Go to Inventory in the sidebar.',
          'Find the SKU you want to adjust.',
          'Click Adjust and enter the new quantity and reason.',
          'Click Save.',
        ],
      },
      {
        heading: 'Check low stock',
        content: [
          'Go to the Dashboard.',
          'Look at the Low stock SKUs and Out-of-stock SKUs cards.',
          'Click a card to open the filtered inventory list.',
          'The Low stock and reorder suggestions table shows suggested reorder quantities.',
        ],
      },
    ],
  },
  {
    id: 'orders',
    title: 'Manage orders',
    icon: '🛒',
    sections: [
      {
        heading: 'Create an order',
        content: [
          'Go to Orders in the sidebar.',
          'Click Create order.',
          'Select the customer and add line items (variant, quantity).',
          'Click Save. The order is created with status Pending.',
        ],
      },
      {
        heading: 'Pick and pack',
        content: [
          'Go to Picking & Packing in the sidebar.',
          'Find the order in the pending list.',
          'Click Pick to mark items as picked.',
          'Click Pack to mark items as packed.',
          'The order moves to Ready to ship.',
        ],
      },
      {
        heading: 'Ship an order',
        content: [
          'Go to Shipping Labels in the sidebar.',
          'Select the order and click Print PDF for the courier label.',
          'Mark the order as shipped.',
        ],
      },
      {
        heading: 'Cancel an order',
        content: [
          'Go to Orders in the sidebar.',
          'Open the order details.',
          'Click Cancel. Reserved stock is released back to available stock.',
        ],
      },
    ],
  },
  {
    id: 'returns',
    title: 'Manage returns',
    icon: '↩️',
    sections: [
      {
        heading: 'Create a return',
        content: [
          'Go to Returns in the sidebar.',
          'Click Create return.',
          'Select the original order and the items being returned.',
          'Enter the reason and click Save.',
        ],
      },
      {
        heading: 'Receive and inspect',
        content: [
          'Go to Returns in the sidebar.',
          'Find the return in the list.',
          'Click Receive to mark items as received.',
          'Click Inspect and choose: restock, mark damaged, or reject.',
        ],
      },
    ],
  },
  {
    id: 'reports',
    title: 'Reports',
    icon: '📈',
    sections: [
      {
        heading: 'Run a report',
        content: [
          'Go to Reports in the sidebar.',
          'Select a report type (for example, GST summary, Sales report, Low stock / reorder).',
          'Set From and To dates if the report needs them.',
          'Click Run report.',
          'Use the Export buttons to download CSV, Excel (.xlsx), or PDF.',
        ],
      },
      {
        heading: 'GST summary report',
        content: [
          'Go to Reports → GST summary.',
          'Select From and To dates.',
          'Click Run report.',
          'The report shows month-by-month output GST, input GST, and net payable.',
          'Use Export → CSV or Export → Excel to download.',
        ],
      },
      {
        heading: 'Financial reports',
        content: [
          'Financial reports (accounts, profit-and-loss) need Warehouse Manager or Administrator role.',
        ],
      },
    ],
  },
  {
    id: 'documents',
    title: 'Company documents',
    icon: '📄',
    sections: [
      {
        heading: 'Manage documents',
        content: [
          'Go to Company Documents in the sidebar.',
          'All signed-in users can view and download documents.',
          'Administrators and Warehouse Managers can upload, edit, and delete.',
          'Allowed file types: PDF, JPG, PNG, WebP, DOC, DOCX, XLS, XLSX, CSV, TXT.',
          'Maximum size is set in App configuration (default 10 MB, range 1–50 MB).',
          'Documents are included in database backups.',
        ],
      },
    ],
  },
  {
    id: 'audit',
    title: 'Audit log',
    icon: '📋',
    sections: [
      {
        heading: 'View and export audit log',
        content: [
          'Go to Audit Log in the sidebar.',
          'Use From and To date filters to narrow the list.',
          'Type in the Search by action, entity, record ID or user box to filter.',
          'Click Export CSV to download a CSV file with all visible rows.',
          'The CSV has columns: Time, User, Email, Action, Entity, Entity ID, Details.',
        ],
      },
      {
        heading: 'Archive old audit logs (Administrator only)',
        content: [
          'Go to Users & Settings → App configuration.',
          'Set olderThanDays (30 to 3650).',
          'Click Archive. The app deletes audit entries older than the specified days and records the action in the audit log.',
        ],
      },
    ],
  },
  {
    id: 'settings',
    title: 'Settings',
    icon: '⚙️',
    sections: [
      {
        heading: 'Manage users',
        content: [
          'Go to Users & Settings → Users.',
          'Click Create user.',
          'Enter name, email, password, and select a role.',
          'Click Save. The new user can sign in immediately.',
        ],
      },
      {
        heading: 'App configuration',
        content: [
          'Go to Users & Settings → App configuration.',
          'Edit company details (GSTIN, address, phone, email). These appear on reports and courier labels.',
          'Set menu labels, hidden items, and group labels.',
          'Set document upload limits and other options.',
        ],
      },
      {
        heading: 'Google Drive backup',
        content: [
          'Go to Users & Settings → Backup & restore.',
          'Click Connect Google Drive and sign in with a Google account.',
          'Click Create backup now to upload a JSON backup to your Google Drive folder.',
          'Set BACKUP_AUTO_UPLOAD in the environment to tick the box automatically on future backups.',
          'To disconnect, click Disconnect.',
        ],
      },
    ],
  },
  {
    id: 'printer',
    title: 'Printer labels',
    icon: '🖨️',
    sections: [
      {
        heading: 'H30CPro printer setup',
        content: [
          'Product labels: 50 × 25 mm. Use the Barcode Generator page, select variants, click Print labels.',
          'Courier labels: 100 × 150 mm. Use Shipping Labels, select an order, click Print PDF.',
          'In the printer dialog: choose the Helett H30CPro printer, set Scale 100% / Actual size, Margins: None.',
          'Print one label first and measure with a ruler. Adjust if bars are clipped.',
        ],
      },
    ],
  },
];

export const FAQ_ITEMS: FaqItem[] = [
  {
    question: 'How do I reset my password?',
    answer: 'Click your name in the top-right corner, then click Password. Enter your current password and a new password (at least 8 characters with a letter and a number).',
  },
  {
    question: 'Why can\'t I see a menu item?',
    answer: 'Menu items depend on your role and permissions. Contact your administrator if you need access to a page.',
  },
  {
    question: 'How do I add a new product category or colour?',
    answer: 'Go to Meta in the top right corner. Review the list of categories and colours. Add any new ones you need before creating products.',
  },
  {
    question: 'Why is my stock showing as reserved?',
    answer: 'Reserved stock is held for open orders that have not been shipped yet. It is subtracted from available stock.',
  },
  {
    question: 'How do I export data?',
    answer: 'Most list pages and reports have an Export button. Click it to download CSV, Excel, or PDF.',
  },
  {
    question: 'What happens when I cancel an order?',
    answer: 'The order status changes to cancelled. Reserved stock is released back to available stock.',
  },
  {
    question: 'Can I undo a stock adjustment?',
    answer: 'Stock adjustments are recorded in the audit log. Contact your administrator to review or correct them.',
  },
  {
    question: 'How do I back up my data?',
    answer: 'Administrators can create a backup from Users & Settings → Backup & restore. Backups include database data and company documents. You can also upload backups to Google Drive.',
  },
  {
    question: 'What file types can I upload as company documents?',
    answer: 'PDF, JPG, PNG, WebP, DOC, DOCX, XLS, XLSX, CSV, and TXT. Maximum size is set in App configuration (default 10 MB).',
  },
  {
    question: 'How do I contact support?',
    answer: 'Open the Help icon (question mark) on any page. Or contact your system administrator.',
  },
  {
    question: 'The app shows "Access denied" on a page. What do I do?',
    answer: 'Your role does not allow that page. Contact your administrator to request the needed permission.',
  },
  {
    question: 'How do I print barcode labels?',
    answer: 'Go to Barcode Generator, select variants, click Print labels. In the printer dialog, choose H30CPro, set Scale to 100% / Actual size, Margins to None. Print one label first and measure with a ruler.',
  },
];