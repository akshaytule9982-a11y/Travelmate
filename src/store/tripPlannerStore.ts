// store/tripPlannerStore.ts
export const TripPlannerStore = {
  setTrip(data: any) {
    localStorage.setItem('ai_planner_draft', JSON.stringify(data))
    window.dispatchEvent(new Event('ai_planner_update'))
  },
  getTrip() {
    return JSON.parse(localStorage.getItem('ai_planner_draft') || 'null')
  },
  clear() {
    localStorage.removeItem('ai_planner_draft')
  }
}
