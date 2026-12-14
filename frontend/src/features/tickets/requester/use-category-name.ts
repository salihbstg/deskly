import { useQuery } from '@tanstack/react-query'

import { publicCategoriesQuery } from '@/features/company/queries'

/** Public liste yalnızca aktif kategorileri döner; bulunamayan ad gösterilmez. */
export function useCategoryName(companyId: string) {
  const categories = useQuery(publicCategoriesQuery(companyId))
  return (id: string) =>
    categories.data?.find((category) => category.id === id)?.name
}
