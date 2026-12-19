export const NO_LEADS_MESSAGE = 'Поиск завершён: подходящие компании не найдены. Попробуйте уточнить город или отрасль.'

export function emptyPipelineOutcome() {
  return {
    job: {
      status: 'done' as const,
      stage: 'done' as const,
      processed: 0,
      total: 0,
      added: 0,
      totalFound: 0,
      message: NO_LEADS_MESSAGE,
      error: undefined,
    },
    completion: {
      status: 'done' as const,
      found: 0,
      added: 0,
    },
  }
}
