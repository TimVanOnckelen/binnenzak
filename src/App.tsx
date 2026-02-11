import { useState, useRef, useEffect } from 'react'
import { Box, HStack } from '@chakra-ui/react'
import './App.css'
import type { FamilyPlan, LifeAspect, Detail } from './types'
import { MindmapVisualization } from './components/MindmapVisualization'
import { SidePanel } from './components/SidePanel'
import { ActionBar } from './components/ActionBar'
import { CodeEditor } from './components/CodeEditor'
import { COLORS } from './constants'

const LOCALSTORAGE_KEY = 'gezinsplan_autosave'

const DEFAULT_ASPECTS: LifeAspect[] = [
  { 
    id: '1', 
    title: 'School/Werk', 
    color: COLORS[0], 
    details: [
      { id: '1-1', content: '<strong>Huide situatie:</strong> Volgt VMBO/HAVO onderwijs op school XYZ' },
      { id: '1-2', content: '<strong>Sterke punten:</strong> Goed in wiskunde, creative en motorische vaardigheden' },
      { id: '1-3', content: '<strong>Uitdagingen:</strong> Concentratie in drukke omgeving, lezen van lange teksten' },
      { id: '1-4', content: '<strong>Doelstellingen:</strong> Diploma behalen, stage in bouwvak volgen' },
      { id: '1-5', content: '<strong>Ondersteuning:</strong> Extra begeleiding Nederlands, mogelijkheid rustige studie ruimte' }
    ] 
  },
  { 
    id: '2', 
    title: 'Gezin', 
    color: COLORS[1], 
    details: [
      { id: '2-1', content: '<strong>Gezinssamenstelling:</strong> Woont samen met beide ouders en jongere broer' },
      { id: '2-2', content: '<strong>Familiedynamiek:</strong> Warme relatie met ouders, goed contact met broer' },
      { id: '2-3', content: '<strong>Huishoudtaken:</strong> Helpt met afwas en schoonmaken kamers' },
      { id: '2-4', content: '<strong>Gezinsactiviteiten:</strong> Weekenduit naar sport, maandelijks familiediner' },
      { id: '2-5', content: '<strong>Communicatie:</strong> Open gesprekken, wekelijkse familiemeeting' }
    ] 
  },
  { 
    id: '3', 
    title: 'Vrienden', 
    color: COLORS[2], 
    details: [
      { id: '3-1', content: '<strong>Vriendschapsgroep:</strong> Vaste groep van 4-5 vrienden sinds vorige school' },
      { id: '3-2', content: '<strong>Sociale interesses:</strong> Voetbal, gaming, films kijken samen' },
      { id: '3-3', content: '<strong>Sociale vaardigheden:</strong> Goed in contacten maken, soms impulsief' },
      { id: '3-4', content: '<strong>Ontmoetingsplekken:</strong> School, voetbalclub, elkaars huizen in weekend' },
      { id: '3-5', content: '<strong>Mogelijke risico\'s:</strong> Groepsdruk bij bepaalde activiteiten' }
    ] 
  },
  { 
    id: '4', 
    title: 'Gezondheid', 
    color: COLORS[3], 
    details: [
      { id: '4-1', content: '<strong>Lichamelijke gezondheid:</strong> Gezond, regelmatig sporten (voetbal 2x per week)' },
      { id: '4-2', content: '<strong>Medische informatie:</strong> Geen medicatie, allergie voor pinda\'s' },
      { id: '4-3', content: '<strong>Slaap:</strong> Ongeveer 8 uur per nacht, soms moeite met slapen door telefoon' },
      { id: '4-4', content: '<strong>Voeding:</strong> Gezonde voeding thuis, veel snacks op school' },
      { id: '4-5', content: '<strong>Mentaal welzijn:</strong> Over het algemeen content, soms wat onzekerheid' }
    ] 
  },
  { 
    id: '5', 
    title: 'Hobby\'s & Interesses', 
    color: COLORS[4], 
    details: [
      { id: '5-1', content: '<strong>Voetbal:</strong> Speelt in jeugdelftaal, wat training en match per week' },
      { id: '5-2', content: '<strong>Gaming:</strong> Speelt graag FIFA en Minecraft met vrienden' },
      { id: '5-3', content: '<strong>Techniek:</strong> Interesse in computers, wil later IT studeren' },
      { id: '5-4', content: '<strong>Muziek:</strong> Luistert naar hiphop en pop, geen instrument' },
      { id: '5-5', content: '<strong>Potentieel:</strong> Zou graag programmeren leren' }
    ] 
  },
  { 
    id: '6', 
    title: 'Toekomst & Doelen', 
    color: COLORS[5],
    details: [
      { id: '6-1', content: '<strong>Korte termijn (1 jaar):</strong> Diploma halen, stage vinden' },
      { id: '6-2', content: '<strong>Middellange termijn (3 jaar):</strong> MBO opleiding IT/Software Development' },
      { id: '6-3', content: '<strong>Lange termijn:</strong> Werken als IT specialist, eigen bedrijf starten' },
      { id: '6-4', content: '<strong>Ondersteuning nodig:</strong> Studiebegeleiding, netwerken in IT sector' }
    ]
  }
]

// Migrate old string-based details to new Detail object format
function migrateDetailsToNewFormat(plan: FamilyPlan): FamilyPlan {
  return {
    ...plan,
    aspects: plan.aspects.map(aspect => ({
      ...aspect,
      details: aspect.details.map(detail => {
        // If detail is a string (old format), convert to Detail object
        if (typeof detail === 'string') {
          return {
            id: Date.now().toString() + Math.random(),
            content: detail
          }
        }
        // If it's already a Detail object, keep it
        return detail
      })
    }))
  }
}

function App() {
  // Initialize plan from localStorage or use defaults
  const [plan, setPlan] = useState<FamilyPlan>(() => {
    try {
      const saved = localStorage.getItem(LOCALSTORAGE_KEY)
      if (saved) {
        const parsed = JSON.parse(saved) as FamilyPlan
        parsed.createdAt = new Date(parsed.createdAt)
        parsed.updatedAt = new Date(parsed.updatedAt)
        // Migrate old format to new format
        return migrateDetailsToNewFormat(parsed)
        return parsed
      }
    } catch (error) {
      console.error('Failed to load from localStorage:', error)
    }
    
    return {
      id: '1',
      familyMember: {
        id: 'member-1',
        name: 'Voornaam',
        photo: undefined,
      },
      aspects: DEFAULT_ASPECTS,
      createdAt: new Date(),
      updatedAt: new Date(),
    }
  })

  const [expandedAspect, setExpandedAspect] = useState<string | null>(null)
  const [editingDetailId, setEditingDetailId] = useState<{ aspectId: string; index: number } | null>(null)
  const [editingDetailValue, setEditingDetailValue] = useState('')
  const [isExporting, setIsExporting] = useState(false)
  const [lastSavedTime, setLastSavedTime] = useState<Date | null>(null)
  const [isCodeEditorOpen, setIsCodeEditorOpen] = useState(false)
  const mindmapRef = useRef<any>(null)

  // Autosave to localStorage whenever plan changes
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        localStorage.setItem(LOCALSTORAGE_KEY, JSON.stringify(plan))
        setLastSavedTime(new Date())
      } catch (error) {
        console.error('Failed to autosave to localStorage:', error)
      }
    }, 1000) // Wait 1 second after last change before saving

    return () => clearTimeout(timer)
  }, [plan])

  const handleDetailClick = (aspectId: string, detailIndex: number, detail: Detail) => {
    setEditingDetailId({ aspectId, index: detailIndex })
    setEditingDetailValue(detail.content)
  }

  const handleAspectClick = (aspectId: string) => {
    // This callback allows the sidebar to trigger focus on the aspect in the mindmap
    // You can enhance this to highlight the aspect in the visualization if needed
    console.log('Aspect selected:', aspectId)
  }

  const handleNew = () => {
    if (window.confirm('Wil je een nieuw gezinsplan aanmaken? Huidige wijzigingen die nog niet zijn opgeslagen gaan verloren.')) {
      setPlan({
        id: '1',
        familyMember: {
          id: 'member-1',
          name: 'Voornaam',
          photo: undefined,
        },
        aspects: DEFAULT_ASPECTS,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      setExpandedAspect(null)
      setEditingDetailId(null)
      setEditingDetailValue('')
      setLastSavedTime(null)
      // Clear localStorage
      localStorage.removeItem(LOCALSTORAGE_KEY)
    }
  }

  const handleExportPNG = async () => {
    setIsExporting(true)
    try {
      if (mindmapRef.current?.exportToPNG) {
        await mindmapRef.current.exportToPNG()
      }
    } finally {
      setIsExporting(false)
    }
  }

  const handleExportSVG = async () => {
    setIsExporting(true)
    try {
      if (mindmapRef.current?.exportToSVG) {
        await mindmapRef.current.exportToSVG()
      }
    } finally {
      setIsExporting(false)
    }
  }

  const handleSave = () => {
    // Serialize plan to JSON
    const planData = JSON.stringify(plan)
    // Encode as base64
    const base64Data = btoa(unescape(encodeURIComponent(planData)))
    // Create blob and download
    const blob = new Blob([base64Data], { type: 'application/octet-stream' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `${plan.familyMember.name}-gezinsplan.gpl`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
  }

  const handleLoad = () => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = '.gpl'
    input.onchange = async (e: any) => {
      const file = e.target.files[0]
      if (!file) return
      
      const reader = new FileReader()
      reader.onload = (event: any) => {
        try {
          // Decode base64
          const base64Data = event.target.result
          const jsonData = decodeURIComponent(escape(atob(base64Data)))
          const loadedPlan = JSON.parse(jsonData) as FamilyPlan
          // Update createdAt and updatedAt to be Date objects
          loadedPlan.createdAt = new Date(loadedPlan.createdAt)
          loadedPlan.updatedAt = new Date(loadedPlan.updatedAt)
          setPlan(loadedPlan)
          setExpandedAspect(null)
          setEditingDetailId(null)
        } catch (error) {
          console.error('Failed to load file:', error)
          alert('Fout bij het laden van bestand. Controleer of het een geldig .gpl bestand is.')
        }
      }
      reader.readAsText(file)
    }
    input.click()
  }

  return isCodeEditorOpen ? (
    <CodeEditor 
      plan={plan} 
      onPlanChange={setPlan} 
      onClose={() => setIsCodeEditorOpen(false)} 
    />
  ) : (
    <Box minH="100vh" h="100vh" bg="gray.50" overflow="hidden" display="flex" flexDir="column">
      {/* Action Bar */}
      <ActionBar 
        onNew={handleNew}
        onExportPNG={handleExportPNG} 
        onExportSVG={handleExportSVG} 
        onSave={handleSave} 
        onLoad={handleLoad}
        onToggleCodeEditor={() => setIsCodeEditorOpen(true)}
        isExporting={isExporting}
        lastSavedTime={lastSavedTime}
      />
      
      {/* Main Content */}
      <HStack h="100%" w="100%" gap={0} flex={1} align="stretch" overflow="hidden">
          {/* Sidebar */}
          <SidePanel 
            plan={plan} 
            onUpdate={setPlan} 
            onAspectClick={handleAspectClick}
            expandedAspect={expandedAspect}
            onExpandedAspectChange={setExpandedAspect}
            onDetailClick={handleDetailClick}
          />
          
          {/* Main canvas */}
          <Box flex={1} h="100%" bg="white" overflow="hidden">
            <MindmapVisualization 
              ref={mindmapRef}
              plan={plan} 
              onUpdate={setPlan}
              expandedAspect={expandedAspect}
              onExpandedAspectChange={setExpandedAspect}
              editingDetailId={editingDetailId}
              onEditingDetailIdChange={setEditingDetailId}
              editingDetailValue={editingDetailValue}
              onEditingDetailValueChange={setEditingDetailValue}
            />
          </Box>
        </HStack>
    </Box>
  )
}

export default App
