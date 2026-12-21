export interface PaginationInput {
  page: number;
  limit: number;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export function getSkip(input: PaginationInput): number {
  return (input.page - 1) * input.limit;
}

export function buildPaginationMeta(input: PaginationInput, total: number): PaginationMeta {
  const totalPages = total === 0 ? 0 : Math.ceil(total / input.limit);

  return {
    page: input.page,
    limit: input.limit,
    total,
    totalPages,
    hasNextPage: input.page < totalPages,
    hasPreviousPage: input.page > 1 && totalPages > 0,
  };
}
