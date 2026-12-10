const { Category } = require('../models/Category');

const CORE_CATEGORIES = [
  { name: 'Fruits', slug: 'fruits', description: 'Fresh seasonal fruits', displayOrder: 1 },
  { name: 'Vegetables', slug: 'vegetables', description: 'Farm-fresh daily vegetables', displayOrder: 2 },
  { name: 'Dairy', slug: 'dairy', description: 'Cheese, butter, paneer and yogurt', displayOrder: 3 },
  { name: 'Milk and eggs', slug: 'milk-and-eggs', description: 'Fresh milk and farm eggs', displayOrder: 4 },
  { name: 'Bakery', slug: 'bakery', description: 'Artisan breads, buns and baked goods', displayOrder: 5 },
  { name: 'Rice and grains', slug: 'rice-and-grains', description: 'Basmati rice, wheat and millets', displayOrder: 6 },
  { name: 'Pulses', slug: 'pulses', description: 'Lentils, dals and legumes', displayOrder: 7 },
  { name: 'Snacks', slug: 'snacks', description: 'Crisps, biscuits and savory bites', displayOrder: 8 },
  { name: 'Beverages', slug: 'beverages', description: 'Juices, tea, coffee and soft drinks', displayOrder: 9 },
  { name: 'Personal care', slug: 'personal-care', description: 'Bath, skin and hygiene essentials', displayOrder: 10 },
  { name: 'Household essentials', slug: 'household-essentials', description: 'Cleaners, detergents and home care', displayOrder: 11 },
  { name: 'Frozen foods', slug: 'frozen-foods', description: 'Frozen veggies, snacks and ice creams', displayOrder: 12 }
];

/**
 * Idempotently seeds the 12 core grocery categories.
 */
async function seedCoreCategories() {
  let createdCount = 0;
  for (const cat of CORE_CATEGORIES) {
    const res = await Category.updateOne(
      { slug: cat.slug },
      { $setOnInsert: { ...cat, isActive: true } },
      { upsert: true }
    );
    if (res.upsertedCount > 0) {
      createdCount += 1;
    }
  }
  return { totalCore: CORE_CATEGORIES.length, createdCount };
}

module.exports = { CORE_CATEGORIES, seedCoreCategories };
