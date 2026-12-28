import 'dotenv/config';
import { randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
type RoleCode = string;
import bcrypt from 'bcryptjs';
import { ROLE_LABELS, ROLE_PERMISSIONS } from '../src/lib/permissions';
import { DEFAULT_SKU_SETTINGS as SKU_DEFAULTS } from '../src/lib/sku';
import { createProduct, variantInclude } from '../src/lib/products';
import type { SessionUser } from '../src/lib/auth';
import { createOrder, reserveOrder, pickOrderItem, packOrderItem, dispatchOrder, markOrderDelivered } from '../src/lib/orders';
import { createReturn, receiveReturnScan, inspectReturn, processReturn } from '../src/lib/commerce';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding Zivbelle Inventory Manager...');

  // Roles and permissions
  const permissions = [
    ['products.read', 'View products'],
    ['products.write', 'Create and edit products'],
    ['products.delete', 'Archive products and variants'],
    ['variants.write', 'Create and edit product variants'],
    ['barcodes.generate', 'Generate and print barcodes'],
    ['qr.manage', 'Manage QR codes'],
    ['inventory.read', 'View inventory'],
    ['inventory.receive', 'Receive stock'],
    ['inventory.stockout', 'Record stock out'],
    ['inventory.adjust', 'Record stock adjustments'],
    ['inventory.count', 'Create and submit stock counts'],
    ['inventory.count.approve', 'Approve stock counts'],
    ['customers.read', 'View customers'],
    ['customers.write', 'Manage customer notes and follow-ups'],
    ['orders.read', 'View orders'],
    ['orders.write', 'Create and edit orders'],
    ['orders.pick', 'Pick order items'],
    ['orders.pack', 'Pack order items'],
    ['orders.dispatch', 'Dispatch packed orders'],
    ['orders.cancel', 'Cancel orders'],
    ['returns.read', 'View returns'],
    ['returns.create', 'Create return requests'],
    ['returns.receive', 'Receive returned items'],
    ['returns.inspect', 'Inspect returned items'],
    ['returns.restock', 'Approve return restocking'],
    ['shipping.read', 'View shipping labels'],
    ['shipping.upload', 'Upload shipping labels'],
    ['suppliers.read', 'View suppliers'],
    ['suppliers.write', 'Manage suppliers'],
    ['reorder.read', 'View reorder suggestions'],
    ['reorder.manage', 'Manage reorder settings'],
    ['purchase-orders.approve', 'Approve purchase orders'],
    ['reports.read', 'View operational reports'],
    ['reports.financial', 'View financial reports'],
    ['users.manage', 'Manage users'],
    ['settings.manage', 'Manage settings'],
    ['integrations.manage', 'Manage integrations'],
    ['audit.read', 'View audit log'],
  ];
  const permMap = new Map<string, string>();
  for (const [code, name] of permissions) {
    const p = await prisma.permission.upsert({ where: { code }, update: { name }, create: { code, name } });
    permMap.set(code, p.id);
  }
  const roleMap = new Map<RoleCode, string>();
  for (const code of Object.keys(ROLE_LABELS) as RoleCode[]) {
    const r = await prisma.role.upsert({
      where: { code },
      update: { name: ROLE_LABELS[code] },
      create: { code, name: ROLE_LABELS[code], description: `${ROLE_LABELS[code]} role` },
    });
    roleMap.set(code, r.id);
    for (const perm of ROLE_PERMISSIONS[code]) {
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: r.id, permissionId: permMap.get(perm)! } },
        update: {},
        create: { roleId: r.id, permissionId: permMap.get(perm)! },
      });
    }
  }

  // Master data
  const categories = [
    { name: 'Flats', code: 'FL' },
    { name: 'Sandals', code: 'SA' },
    { name: 'Heels', code: 'HE' },
    { name: 'Sneakers', code: 'SN' },
    { name: 'Other', code: 'OT' },
  ];
  for (const c of categories) {
    await prisma.category.upsert({ where: { name: c.name }, update: { code: c.code }, create: c });
  }
  const colours = [
    { name: 'Black', code: 'BLK' }, { name: 'Beige', code: 'BEG' }, { name: 'Tan', code: 'TAN' },
    { name: 'White', code: 'WHT' }, { name: 'Pink', code: 'PNK' }, { name: 'Olive', code: 'OLV' },
    { name: 'Grey', code: 'GRY' },
  ];
  for (const c of colours) {
    await prisma.colour.upsert({ where: { name: c.name }, update: { code: c.code }, create: c });
  }
  for (let eu = 36; eu <= 45; eu += 1) {
    await prisma.size.upsert({ where: { label: String(eu) }, update: { sortOrder: eu * 10 }, create: { label: String(eu), sortOrder: eu * 10 } });
  }

  const warehouse = await prisma.warehouse.upsert({
    where: { code: 'MAIN' },
    update: {},
    create: { code: 'MAIN', name: 'Zivbelle Warehouse', address: 'Indore, Madhya Pradesh, India' },
  });
  const locations = ['A-01', 'A-02', 'A-03', 'B-01', 'B-02'];
  for (const code of locations) {
    await prisma.warehouseLocation.upsert({
      where: { warehouseId_code: { warehouseId: warehouse.id, code } },
      update: {},
      create: { warehouseId: warehouse.id, code, description: `Rack ${code}` },
    });
  }

  const channels = [
    { code: 'WEBSITE', name: 'Zivbelle Website', requiresExternalId: false },
    { code: 'MEESHO', name: 'Meesho', requiresExternalId: true },
    { code: 'AMAZON', name: 'Amazon', requiresExternalId: true },
    { code: 'MYNTRA', name: 'Myntra', requiresExternalId: true },
    { code: 'FLIPKART', name: 'Flipkart', requiresExternalId: true },
    { code: 'OTHER', name: 'Other Marketplace', requiresExternalId: false },
  ];
  for (const ch of channels) {
    await prisma.salesChannel.upsert({ where: { code: ch.code }, update: { name: ch.name, requiresExternalId: ch.requiresExternalId }, create: ch });
  }

  await prisma.setting.upsert({ where: { key: 'sku_rules' }, update: {}, create: { key: 'sku_rules', value: SKU_DEFAULTS as unknown as object } });
  await prisma.setting.upsert({
    where: { key: 'company_info' },
    update: {},
    create: {
      key: 'company_info',
      value: {
        name: 'ZIVBELLE LIFESTYLE PRIVATE LIMITED',
        address: 'Indore, Madhya Pradesh, India',
        gstin: '',
        phone: '',
        email: '',
      },
    },
  });

  await prisma.integrationConfig.upsert({
    where: { key: 'website' },
    update: {},
    create: {
      key: 'website',
      name: 'Zivbelle Website Order Webhook',
      provider: 'zivbelle-website',
      isEnabled: process.env.WEBSITE_INTEGRATION_ENABLED === 'true' && Boolean(process.env.WEBSITE_WEBHOOK_SECRET),
      config: { webhookPath: '/api/webhooks/orders', secretEnv: 'WEBSITE_WEBHOOK_SECRET' },
    },
  });
  await prisma.integrationConfig.upsert({
    where: { key: 'shiprocket' },
    update: {},
    create: {
      key: 'shiprocket',
      name: 'Shiprocket Shipping Provider',
      provider: 'shiprocket',
      isEnabled: false,
      config: { adapter: 'src/lib/shipping-adapter.ts', requiredCredentials: ['email', 'password'], status: 'NOT_CONFIGURED' },
    },
  });
  await prisma.integrationConfig.upsert({
    where: { key: 'meesho' },
    update: {},
    create: { key: 'meesho', name: 'Meesho Order Import', provider: 'csv', isEnabled: true, config: { mode: 'CSV import + manual entry' } },
  });
  await prisma.integrationConfig.upsert({
    where: { key: 'amazon' },
    update: {},
    create: { key: 'amazon', name: 'Amazon Order Import', provider: 'csv', isEnabled: true, config: { mode: 'CSV import + manual entry' } },
  });
  await prisma.integrationConfig.upsert({
    where: { key: 'myntra' },
    update: {},
    create: { key: 'myntra', name: 'Myntra Order Import', provider: 'csv', isEnabled: true, config: { mode: 'CSV import + manual entry' } },
  });
  await prisma.integrationConfig.upsert({
    where: { key: 'flipkart' },
    update: {},
    create: { key: 'flipkart', name: 'Flipkart Order Import', provider: 'csv', isEnabled: true, config: { mode: 'CSV import + manual entry' } },
  });

  // Users
  const adminEmail = (process.env.SEED_ADMIN_EMAIL || 'admin@zivbelle.local').toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;
  if (!adminPassword) throw new Error('SEED_ADMIN_PASSWORD must be set before seeding.');
  const admin = await prisma.user.upsert({
    where: { email: adminEmail },
    update: { name: process.env.SEED_ADMIN_NAME || 'Zivbelle Admin', roleId: roleMap.get('ADMIN')! },
    create: {
      name: process.env.SEED_ADMIN_NAME || 'Zivbelle Admin',
      email: adminEmail,
      passwordHash: await bcrypt.hash(adminPassword, 12),
      roleId: roleMap.get('ADMIN')!,
    },
  });
  console.log(`Admin ready: ${admin.email}`);

  const demo = process.env.SEED_DEMO_DATA !== 'false';
  let manager = admin;
  let staff = admin;
  if (demo) {
    const managerEmail = (process.env.SEED_MANAGER_EMAIL || 'manager@zivbelle.local').toLowerCase();
    const staffEmail = (process.env.SEED_STAFF_EMAIL || 'staff@zivbelle.local').toLowerCase();
    const managerPassword = process.env.SEED_MANAGER_PASSWORD || `Mgr-${randomBytes(6).toString('base64url')}`;
    const staffPassword = process.env.SEED_STAFF_PASSWORD || `Stf-${randomBytes(6).toString('base64url')}`;
    const existingManager = await prisma.user.findUnique({ where: { email: managerEmail } });
    manager = existingManager ?? await prisma.user.create({
      data: { name: 'Warehouse Manager', email: managerEmail, passwordHash: await bcrypt.hash(managerPassword, 12), roleId: roleMap.get('WAREHOUSE_MANAGER')! },
    });
    const existingStaff = await prisma.user.findUnique({ where: { email: staffEmail } });
    staff = existingStaff ?? await prisma.user.create({
      data: { name: 'Warehouse Staff', email: staffEmail, passwordHash: await bcrypt.hash(staffPassword, 12), roleId: roleMap.get('WAREHOUSE_STAFF')! },
    });
    if (!existingManager) console.log(`Demo manager: ${managerEmail} / ${managerPassword}`);
    if (!existingStaff) console.log(`Demo staff: ${staffEmail} / ${staffPassword}`);
  }

  const adminSession: SessionUser = { id: admin.id, name: admin.name, email: admin.email, role: 'ADMIN', roleName: ROLE_LABELS.ADMIN };
  const managerSession: SessionUser = { id: manager.id, name: manager.name, email: manager.email, role: 'WAREHOUSE_MANAGER', roleName: ROLE_LABELS.WAREHOUSE_MANAGER };
  const staffSession: SessionUser = { id: staff.id, name: staff.name, email: staff.email, role: 'WAREHOUSE_STAFF', roleName: ROLE_LABELS.WAREHOUSE_STAFF };

  if (!demo) {
    console.log('SEED_DEMO_DATA=false: no demo data created.');
    return;
  }

  const suppliers = await prisma.supplier.count();
  if (suppliers === 0) {
    await prisma.supplier.createMany({
      data: [
        { name: 'Shree Footwear Distributors', contactPerson: 'Rakesh Jain', phone: '9826011122', email: 'sales@shreefootwear.example', gstin: '23AABCS1234F1Z5', address: 'Sarafa Bazaar, Indore, MP' },
        { name: 'Agra Sole House', contactPerson: 'Meena Gupta', phone: '9839033344', email: 'orders@agrasole.example', gstin: '09AABCA5678K1Z2', address: 'Sanjay Place, Agra, UP' },
      ],
    });
  }

  const productCount = await prisma.product.count();
  if (productCount > 0) {
    console.log('Demo products already exist; skipping demo products and orders.');
    return;
  }

  const cats = new Map((await prisma.category.findMany()).map((c) => [c.name, c]));
  const cols = new Map((await prisma.colour.findMany()).map((c) => [c.name, c]));
  const szs = new Map((await prisma.size.findMany()).map((s) => [s.label, s]));
  const locs = await prisma.warehouseLocation.findMany({ where: { warehouseId: warehouse.id }, orderBy: { code: 'asc' } });

  function variantsFor(colours: string[], sizes: string[], price: { cost: number; sell: number; mrp: number }, stocks: number[], startIndex = 0) {
    const out: { colourId: string; sizeId: string; costPrice: number; sellingPrice: number; mrp: number; openingStock: number; reorderLevel: number; locationId: string }[] = [];
    let i = 0;
    for (const c of colours) {
      for (const s of sizes) {
        const loc = locs[(startIndex + i) % locs.length];
        out.push({
          colourId: cols.get(c)!.id,
          sizeId: szs.get(s)!.id,
          costPrice: price.cost,
          sellingPrice: price.sell,
          mrp: price.mrp,
          openingStock: stocks[i % stocks.length],
          reorderLevel: 5,
          locationId: loc.id,
        });
        i += 1;
      }
    }
    return out;
  }

  const p1 = await createProduct({
    name: "Women's Casual Flats", designCode: '101', categoryId: cats.get('Flats')!.id,
    description: 'Lightweight everyday flats with cushioned insole.', costPrice: 320, sellingPrice: 699, mrp: 999,
    hsnCode: '6402', gstRate: 5,
    variants: variantsFor(['Black', 'Beige', 'Tan'], ['38', '39', '40', '41', '42'], { cost: 320, sell: 699, mrp: 999 }, [14, 9, 4, 18, 7, 12, 3, 20, 8, 6, 11, 2, 16, 10, 5]),
  }, adminSession);

  await createProduct({
    name: 'Tan Block Heel Sandals', designCode: '205', categoryId: cats.get('Sandals')!.id,
    description: 'Block heel sandals with buckle closure.', costPrice: 480, sellingPrice: 1099, mrp: 1499,
    hsnCode: '6402', gstRate: 5,
    variants: variantsFor(['Tan', 'Pink'], ['38', '39', '40', '41'], { cost: 480, sell: 1099, mrp: 1499 }, [9, 7, 5, 12, 6, 4, 8, 3], 1),
  }, adminSession);

  await createProduct({
    name: 'Embellished Party Heels', designCode: '301', categoryId: cats.get('Heels')!.id,
    description: 'Embellished heels for events and parties.', costPrice: 650, sellingPrice: 1499, mrp: 1999,
    hsnCode: '6402', gstRate: 5,
    variants: variantsFor(['Beige', 'Black'], ['38', '39', '40', '41'], { cost: 650, sell: 1499, mrp: 1999 }, [6, 4, 9, 3, 5, 2, 7, 6], 2),
  }, adminSession);

  await createProduct({
    name: 'Everyday Sneakers', designCode: '410', categoryId: cats.get('Sneakers')!.id,
    description: 'Casual lace-up sneakers with rubber sole.', costPrice: 560, sellingPrice: 1299, mrp: 1799,
    hsnCode: '6404', gstRate: 5,
    variants: variantsFor(['White', 'Grey'], ['39', '40', '41', '42', '43'], { cost: 560, sell: 1299, mrp: 1799 }, [10, 15, 8, 6, 12, 9, 7, 14, 4, 11], 3),
  }, adminSession);

  // Demo orders that exercise the full lifecycle. Stock levels above are sufficient.
  const demoVariants = (await prisma.productVariant.findMany({ include: variantInclude, orderBy: { sku: 'asc' } }));
  const vBySku = new Map(demoVariants.map((v) => [v.sku, v]));
  const pick = (sku: string) => vBySku.get(sku)!;
  const customer = (i: number) => ({
    name: ['Priya Sharma', 'Ananya Verma', 'Neha Patel', 'Ritu Singh', 'Kavya Nair', 'Shreya Joshi'][i % 6],
    phone: `98765432${String(10 + i).padStart(2, '0')}`,
    email: `customer${i}@example.com`,
    addressLine1: `${12 + i} MG Road`,
    addressLine2: i % 2 ? 'Near Tower Square' : '',
    city: ['Indore', 'Bhopal', 'Ujjain', 'Dewas', 'Indore', 'Pune'][i % 6],
    state: i === 5 ? 'Maharashtra' : 'Madhya Pradesh',
    pincode: ['452001', '462001', '456001', '455001', '452010', '411001'][i % 6],
  });
  const daysAgo = (n: number) => new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString();

  // 1. NEW website order
  await createOrder({
    channelCode: 'WEBSITE', externalOrderId: 'WEB-DEMO-1001', orderDate: daysAgo(0), customer: customer(0),
    paymentStatus: 'PAID', paymentMethod: 'UPI', items: [{ sku: 'ZB-FL-101-BLK-06', quantity: 1 }], createdById: manager.id,
  });

  // 2. CONFIRMED (reserved) marketplace order
  const o2 = await createOrder({
    channelCode: 'MEESHO', externalOrderId: 'MS-DEMO-1002', orderDate: daysAgo(1), customer: customer(1),
    paymentStatus: 'COD', paymentMethod: 'COD', items: [{ sku: 'ZB-FL-101-BEG-07', quantity: 2 }], createdById: manager.id,
  });
  await reserveOrder(o2.id, managerSession);

  // 3. PICKING / PACKING order with two lines (partially packed)
  const o3 = await createOrder({
    channelCode: 'AMAZON', externalOrderId: 'AMZ-DEMO-1003', orderDate: daysAgo(2), customer: customer(2),
    paymentStatus: 'PAID', paymentMethod: 'Prepaid', items: [{ sku: 'ZB-HE-301-BLK-06', quantity: 2 }, { sku: 'ZB-HE-301-BEG-07', quantity: 1 }], createdById: manager.id,
  });
  await reserveOrder(o3.id, managerSession);
  await pickOrderItem(o3.id, 'ZB-HE-301-BLK-06', staffSession, 2);
  await pickOrderItem(o3.id, 'ZB-HE-301-BEG-07', staffSession, 1);
  await packOrderItem(o3.id, 'ZB-HE-301-BLK-06', staffSession, 1);

  // 4. PACKED order waiting for dispatch
  const o4 = await createOrder({
    channelCode: 'FLIPKART', externalOrderId: 'FK-DEMO-1004', orderDate: daysAgo(3), customer: customer(3),
    paymentStatus: 'COD', paymentMethod: 'COD', items: [{ sku: 'ZB-SN-410-WHT-08', quantity: 2 }], createdById: manager.id,
  });
  await reserveOrder(o4.id, managerSession);
  await pickOrderItem(o4.id, 'ZB-SN-410-WHT-08', staffSession, 2);
  await packOrderItem(o4.id, 'ZB-SN-410-WHT-08', staffSession, 2);

  // 5. SHIPPED order, later partially returned as DAMAGED
  const o5 = await createOrder({
    channelCode: 'WEBSITE', externalOrderId: 'WEB-DEMO-1005', orderDate: daysAgo(5), customer: customer(4),
    paymentStatus: 'PAID', paymentMethod: 'Card', items: [{ sku: 'ZB-SA-205-TAN-06', quantity: 2 }], createdById: admin.id,
  });
  await reserveOrder(o5.id, managerSession);
  await pickOrderItem(o5.id, 'ZB-SA-205-TAN-06', staffSession, 2);
  await packOrderItem(o5.id, 'ZB-SA-205-TAN-06', staffSession, 2);
  const shipped5 = await dispatchOrder(o5.id, { courier: 'Delhivery', awbNumber: 'DEMO-AWB-50001' }, managerSession);
  const ret5 = await createReturn({ orderId: o5.id, reason: 'Sole separated in transit', items: [{ orderItemId: shipped5.items[0].id, quantity: 1 }] }, managerSession);
  await receiveReturnScan(ret5.id, 'ZB-SA-205-TAN-06', staffSession, 1);
  await inspectReturn(ret5.id, { inspectionNotes: 'Sole damaged. Not resalable.', items: [{ itemId: ret5.items[0].id, condition: 'DAMAGED' }] }, managerSession);
  await processReturn(ret5.id, adminSession);

  // 6. DELIVERED order with a resalable return
  const o6 = await createOrder({
    channelCode: 'WEBSITE', externalOrderId: 'WEB-DEMO-1006', orderDate: daysAgo(7), customer: customer(5),
    paymentStatus: 'PAID', paymentMethod: 'UPI', items: [{ sku: 'ZB-SN-410-GRY-07', quantity: 1 }], createdById: admin.id,
  });
  await reserveOrder(o6.id, managerSession);
  await pickOrderItem(o6.id, 'ZB-SN-410-GRY-07', staffSession, 1);
  await packOrderItem(o6.id, 'ZB-SN-410-GRY-07', staffSession, 1);
  const shipped6 = await dispatchOrder(o6.id, { courier: 'Blue Dart', awbNumber: 'DEMO-AWB-60002' }, managerSession);
  await markOrderDelivered(o6.id, managerSession);
  const ret6 = await createReturn({ orderId: o6.id, reason: 'Size too small', items: [{ orderItemId: shipped6.items[0].id, quantity: 1 }] }, managerSession);
  await receiveReturnScan(ret6.id, 'ZB-SN-410-GRY-07', staffSession, 1);
  await inspectReturn(ret6.id, { inspectionNotes: 'Unused, original box intact.', items: [{ itemId: ret6.items[0].id, condition: 'RESALABLE' }] }, managerSession);
  await processReturn(ret6.id, adminSession);

  console.log('Demo data created: 4 products, 41 variants, 6 orders (NEW, CONFIRMED, PACKING, PACKED, SHIPPED, DELIVERED), 2 returns.');
  console.log(`Product IDs: ${p1.productCode} and others.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
