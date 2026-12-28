import { check } from '../core/records'
const queries = {
  sales:
    'query Sales { shop { name currencyCode } shopifyqlQuery(query:"FROM sales SHOW total_sales, net_sales, orders SINCE -30d UNTIL yesterday") { tableData { rows } parseErrors } }',
  shop: 'query IdentifyStore { shop { name } }',
  catalog:
    'query Catalog { shop { name } products(first: 10) { nodes { title handle status totalInventory } pageInfo { hasNextPage } } }',
  counts:
    'query CatalogTotals { shop { name } productsCount { count precision } collectionsCount { count precision } }',
}
export type ShopifyRead = keyof typeof queries

export function shopifyRequest(operation: ShopifyRead) {
  check(Object.hasOwn(queries, operation), 'Choose an approved Shopify read.')
  return { query: queries[operation] }
}
