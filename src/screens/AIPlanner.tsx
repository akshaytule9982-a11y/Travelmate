import { useNavigate } from 'react-router-dom'
import AITripPlannerScreen from './AITripPlannerScreen'

export default function AIPlanner() {
  const nav = useNavigate()
  return <AITripPlannerScreen onClose={() => nav('/trips')} />
}
