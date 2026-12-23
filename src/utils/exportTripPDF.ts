import jsPDF from 'jspdf'

export interface PDFTripData {
  title?: string
  destination: string
  fromCity?: string
  duration?: string
  totalBudget?: string
  totalDistance?: string
  status?: string
  budgetBreakdown?: {
    transit?: string
    hotel?: string
    food?: string
    activities?: string
    [key: string]: string | undefined
  }
  actualSpent?: number
  notes?: string
  rawText?: string
  days?: Array<{
    day: number
    title: string
    cost?: string
    distances?: string[]
    main?: string[]
    nearby?: string[]
    optional?: string[]
    food?: string
    completed?: boolean
    completedActivities?: number[]
  }>
}

export function exportTripToPDF(trip: PDFTripData): void {
  if (!trip || !trip.destination) return

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  })

  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const margin = 14
  const contentWidth = pageWidth - margin * 2
  let y = margin

  const addHeader = (isFirstPage: boolean) => {
    // Header banner
    doc.setFillColor(0, 114, 255) // Royal blue #0072FF
    doc.rect(margin, y, contentWidth, isFirstPage ? 22 : 12, 'F')

    doc.setTextColor(255, 255, 255)
    doc.setFont('helvetica', 'bold')

    if (isFirstPage) {
      doc.setFontSize(16)
      doc.text(`TRAVELMATE - ITINERARY & COSTING PLAN`, margin + 5, y + 9)
      doc.setFontSize(9)
      doc.setFont('helvetica', 'normal')
      doc.text(
        `Destination: ${trip.destination.toUpperCase()} | Generated with AI Trip Planner`,
        margin + 5,
        y + 16
      )
      y += 28
    } else {
      doc.setFontSize(10)
      doc.text(`${trip.destination.toUpperCase()} ITINERARY (CONTINUED)`, margin + 5, y + 8)
      y += 18
    }
  }

  const checkPageBreak = (neededHeight: number) => {
    if (y + neededHeight > pageHeight - 16) {
      // Add footer to current page
      addFooter()
      doc.addPage()
      y = margin
      addHeader(false)
    }
  }

  const addFooter = () => {
    const pageNum = doc.getCurrentPageInfo().pageNumber
    doc.setFontSize(8)
    doc.setTextColor(150, 150, 150)
    doc.setFont('helvetica', 'normal')
    doc.text(
      `TravelMate • Your Smart Journey & Expense Companion • Page ${pageNum}`,
      pageWidth / 2,
      pageHeight - 8,
      { align: 'center' }
    )
  }

  // Build First Page Header
  addHeader(true)

  // Trip Summary Card
  doc.setFillColor(248, 250, 255)
  doc.setDrawColor(220, 230, 245)
  doc.roundedRect(margin, y, contentWidth, 24, 3, 3, 'FD')

  doc.setFontSize(12)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(26, 29, 41)
  doc.text(`${trip.title || `${trip.destination} Itinerary`}`, margin + 5, y + 7)

  doc.setFontSize(9)
  doc.setFont('helvetica', 'normal')
  doc.setTextColor(70, 80, 95)
  const originText = trip.fromCity ? `From: ${trip.fromCity}  |  ` : ''
  const durText = trip.duration ? `Duration: ${trip.duration}  |  ` : ''
  const statusText = trip.status ? `Status: ${trip.status}` : 'Status: Planned'
  doc.text(`${originText}${durText}${statusText}`, margin + 5, y + 14)

  const distText = trip.totalDistance ? `Distance: ${trip.totalDistance}` : ''
  const budgetText = trip.totalBudget ? `Budget: ${trip.totalBudget}` : ''
  const spentText = trip.actualSpent ? ` | Actual Spent: ₹${trip.actualSpent.toLocaleString('en-IN')}` : ''
  doc.text(`${budgetText}${spentText}  ${distText ? `|  ${distText}` : ''}`, margin + 5, y + 20)

  y += 30

  // Costing & Budget Breakdown Section
  if (trip.budgetBreakdown) {
    checkPageBreak(35)
    doc.setFontSize(11)
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(0, 114, 255)
    doc.text('BUDGET & COSTING BREAKDOWN', margin, y)
    y += 5

    // Costing table
    doc.setFillColor(245, 247, 252)
    doc.rect(margin, y, contentWidth, 7, 'F')
    doc.setFontSize(8)
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(50, 50, 70)
    doc.text('CATEGORY', margin + 4, y + 5)
    doc.text('ESTIMATED COST & COVERAGE', margin + 65, y + 5)
    y += 7

    const categories = [
      { key: 'transit', label: 'Transit / Commute', val: trip.budgetBreakdown.transit || 'As per flights/train' },
      { key: 'hotel', label: 'Stay / Accommodation', val: trip.budgetBreakdown.hotel || 'Hotel & taxes' },
      { key: 'food', label: 'Food & Dining', val: trip.budgetBreakdown.food || 'Meals & street treats' },
      { key: 'activities', label: 'Activities & Entry', val: trip.budgetBreakdown.activities || 'Sightseeing passes' },
    ]

    doc.setFont('helvetica', 'normal')
    categories.forEach((cat, idx) => {
      if (idx % 2 === 0) {
        doc.setFillColor(255, 255, 255)
      } else {
        doc.setFillColor(250, 251, 255)
      }
      doc.rect(margin, y, contentWidth, 6.5, 'F')
      doc.setTextColor(30, 30, 40)
      doc.text(cat.label, margin + 4, y + 4.5)
      doc.text(String(cat.val), margin + 65, y + 4.5)
      y += 6.5
    })

    y += 6
  }

  // Day-by-Day Itinerary Section
  if (trip.days && trip.days.length > 0) {
    checkPageBreak(15)
    doc.setFontSize(11)
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(0, 114, 255)
    doc.text('DAY-BY-DAY ROUTE & ITINERARY', margin, y)
    y += 6

    trip.days.forEach((day) => {
      // Estimate height needed for this day
      const mainLinesCount = day.main ? day.main.length : 0
      const distLinesCount = day.distances ? day.distances.length : 0
      const approxHeight = 22 + mainLinesCount * 5 + distLinesCount * 4.5

      checkPageBreak(Math.min(approxHeight, 60))

      // Day Title Bar
      doc.setFillColor(235, 243, 255)
      doc.setDrawColor(180, 210, 255)
      doc.rect(margin, y, contentWidth, 7, 'FD')

      doc.setFontSize(9.5)
      doc.setFont('helvetica', 'bold')
      doc.setTextColor(0, 80, 180)
      const dayStatus = day.completed ? ' [✓ COMPLETED]' : ''
      doc.text(`DAY ${day.day}: ${day.title.toUpperCase()}${dayStatus}`, margin + 3, y + 5)

      if (day.cost) {
        doc.setFontSize(8.5)
        doc.text(`Est. Cost: ${day.cost}`, pageWidth - margin - 35, y + 5)
      }
      y += 10

      // Distances / Transit
      if (day.distances && day.distances.length > 0) {
        doc.setFontSize(8)
        doc.setFont('helvetica', 'bold')
        doc.setTextColor(80, 90, 110)
        doc.text('Distances & Transit:', margin + 3, y)
        y += 4

        doc.setFont('helvetica', 'normal')
        day.distances.forEach((dist) => {
          checkPageBreak(6)
          const lines = doc.splitTextToSize(`• ${dist}`, contentWidth - 8)
          doc.text(lines, margin + 5, y)
          y += lines.length * 3.8
        })
        y += 2
      }

      // Main Schedule
      if (day.main && day.main.length > 0) {
        doc.setFontSize(8)
        doc.setFont('helvetica', 'bold')
        doc.setTextColor(40, 50, 70)
        doc.text('Schedule & Activities:', margin + 3, y)
        y += 4

        doc.setFont('helvetica', 'normal')
        day.main.forEach((act, actIdx) => {
          checkPageBreak(6)
          const isActCompleted = day.completedActivities?.includes(actIdx)
          const checkPrefix = isActCompleted ? '[✓] ' : '[ ] '
          const lines = doc.splitTextToSize(`${checkPrefix}${act}`, contentWidth - 8)
          doc.text(lines, margin + 5, y)
          y += lines.length * 3.8
        })
        y += 2
      }

      // Food / Dining
      if (day.food) {
        checkPageBreak(6)
        doc.setFontSize(8)
        doc.setFont('helvetica', 'italic')
        doc.setTextColor(100, 100, 120)
        const foodLines = doc.splitTextToSize(`Dining recommendation: ${day.food}`, contentWidth - 8)
        doc.text(foodLines, margin + 5, y)
        y += foodLines.length * 3.8 + 2
      }

      y += 4
    })
  }

  // Raw text itinerary if provided
  if (trip.rawText && trip.rawText.trim()) {
    checkPageBreak(20)
    doc.setFontSize(11)
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(0, 114, 255)
    doc.text('DAY-BY-DAY ITINERARY', margin, y)
    y += 6

    doc.setFontSize(8.5)
    doc.setFont('helvetica', 'normal')
    doc.setTextColor(40, 50, 70)
    const textLines = doc.splitTextToSize(trip.rawText, contentWidth - 6)
    for (const line of textLines) {
      checkPageBreak(5)
      doc.text(line, margin + 3, y)
      y += 4.2
    }
    y += 4
  }

  // Trip Notes Section if available
  if (trip.notes && trip.notes.trim()) {
    checkPageBreak(25)
    doc.setFontSize(10)
    doc.setFont('helvetica', 'bold')
    doc.setTextColor(0, 114, 255)
    doc.text('PERSONAL TRAVEL NOTES & BOOKINGS', margin, y)
    y += 5

    doc.setFontSize(8.5)
    doc.setFont('helvetica', 'normal')
    doc.setTextColor(50, 50, 60)
    const noteLines = doc.splitTextToSize(trip.notes, contentWidth - 6)
    doc.text(noteLines, margin + 3, y)
    y += noteLines.length * 4 + 4
  }

  // Add footer to final page
  addFooter()

  // Save the PDF
  const safeDest = trip.destination.replace(/[^a-zA-Z0-9]/g, '_')
  doc.save(`${safeDest}_TravelMate_Itinerary.pdf`)
}
