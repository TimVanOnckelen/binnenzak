import { useState, useRef, useEffect } from 'react'
import { Box, HStack, VStack, Text } from '@chakra-ui/react'
import qrcode from 'qrcode-generator'
import './App.css'
import type { FamilyPlan, LifeAspect, Detail, PageSize, PageOrientation } from './types'
import { MindmapVisualization } from './components/MindmapVisualization'
import { SidePanel } from './components/SidePanel'
import { ActionBar } from './components/ActionBar'
import { CodeEditor } from './components/CodeEditor'
import { WysiwygEditor } from './components/WysiwygEditor'
import { Disclaimer } from './components/Disclaimer'
import { COLORS } from './constants'

const LOCALSTORAGE_KEY = 'gezinsplan_autosave'
const PAGE_SIZE_KEY = 'gezinsplan_page_size'
const PAGE_ORIENTATION_KEY = 'gezinsplan_page_orientation'

// Generates a QR-code as a data-URL <img>, matching the DSL's `[qr: ...]`
// directive so the result round-trips correctly through planToDSL/dslToPlan.
function qrImage(text: string): string {
  const qr = qrcode(0, 'M')
  qr.addData(text)
  qr.make()
  const src = qr.createDataURL(6, 4)
  return `<img src="${src}" alt="QR-code: ${text}" style="max-width: 100%; height: auto; border-radius: 4px; margin: 8px 0;" />`
}

const DEFAULT_ASPECTS: LifeAspect[] = [
  {
    id: '1',
    title: 'School/Werk',
    color: COLORS[0],
    details: [
      { id: '1-1', content: '<strong>Situatie:</strong> 2de jaar ASO, secundair onderwijs Gent' },
      { id: '1-2', content: '<strong>Sterke punten:</strong> Wiskunde, techniek, creatief' },
      { id: '1-3', content: '<strong>Uitdagingen:</strong> Concentratie, lange teksten' }
    ],
    subAspects: [
      {
        id: '1-sub-1',
        title: 'Vakken',
        color: '#FF8C8C',
        details: [
          { id: '1-sub-1-1', content: '<strong>Sterke vakken:</strong> Wiskunde, Informatica, Tekenen' },
          { id: '1-sub-1-2', content: '<strong>Moeilijke vakken:</strong> Frans, Nederlands' },
          {
            id: '1-sub-1-3',
            content: '<strong>Wekelijks rooster:</strong>' +
              '<table><tr><th>Dag</th><th>Vak</th></tr>' +
              '<tr><td>Maandag</td><td>Wiskunde</td></tr>' +
              '<tr><td>Woensdag</td><td>Informatica</td></tr>' +
              '<tr><td>Vrijdag</td><td>Tekenen</td></tr></table>'
          }
        ]
      }
    ]
  },
  {
    id: '2',
    title: 'Gezin & Vrienden',
    color: COLORS[1],
    details: [
      { id: '2-1', content: '<strong>Gezin:</strong> Woont met beide ouders en zus in Antwerpen' },
      { id: '2-2', content: '<strong>Vrienden:</strong> Vaste groep van 4-5 vrienden uit school' },
      { id: '2-3', content: '<strong>Contacten:</strong> Warm gezin, goed sociaal contact', startNewRow: false },
      {
        id: '2-4',
        content: '<strong>Contactkaart ouders:</strong>' + qrImage('https://example.com/contact/ouders')
      }
    ]
  },
  {
    id: '3',
    title: 'Gezondheid & Welzijn',
    color: COLORS[2],
    details: [
      { id: '3-1', content: '<strong>Gezondheid:</strong> Gezond, regelmatig sporten (voetbal, skateboarden)' },
      { id: '3-2', content: '<strong>Slaap & Voeding:</strong> 8 uur slaap, gezonde voeding thuis' },
      { id: '3-3', content: '<strong>Welzijn:</strong> Over het algemeen content, soms onzekerheid',
        sections: [
          {
            id: 'caw-1',
            title: 'CAW Ondersteuning',
            content: '<p><strong>Centrum voor Algemeen Welzijn (CAW)</strong></p><p>Professionele ondersteuning beschikbaar voor mentaal welzijn en persoonlijke begeleiding.</p>'
          }
        ]
      }
    ]
  },
  {
    id: '4',
    title: 'Hobby\'s & Toekomst',
    color: COLORS[3],
    details: [
      { id: '4-1', content: '<strong>Hobby\'s:</strong> Voetbal, gaming (FIFA, Minecraft), skateboarden' },
      { id: '4-2', content: '<strong>Interesses:</strong> Computers, technologie, IT' },
      { id: '4-3', content: '<strong>Doelen:</strong> HBO-IT opleiding, werken als IT specialist' }
    ],
    subAspects: [
      {
        id: '4-sub-1',
        title: 'Toekomstplannen',
        color: '#FFC08C',
        details: [
          { id: '4-sub-1-1', content: '<strong>Volgende stap:</strong> Stage lopen bij een IT-bedrijf' },
          {
            id: '4-sub-1-2',
            content: '<strong>Begeleiding:</strong> Ondersteuning bij studiekeuze en stage',
            sections: [
              {
                id: 'studie-1',
                title: 'Studiebegeleiding',
                content: '<p>Wekelijks contact met de studiecoach voor opvolging van het traject.</p>'
              }
            ]
          }
        ]
      }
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
  // Initialize plan from localStorage or with empty plan
  const [plan, setPlan] = useState<FamilyPlan>(() => {
    try {
      const saved = localStorage.getItem(LOCALSTORAGE_KEY)
      if (saved) {
        const parsed = JSON.parse(saved) as FamilyPlan
        parsed.createdAt = new Date(parsed.createdAt)
        parsed.updatedAt = new Date(parsed.updatedAt)
        // Migrate old format to new format
        return migrateDetailsToNewFormat(parsed)
      }
    } catch (error) {
      console.error('Failed to load from localStorage:', error)
    }
    
    // Return empty plan as default
    return {
      id: '1',
      familyMember: {
        id: 'member-1',
        name: 'Gezin',
        photo: undefined,
      },
      aspects: [],
      createdAt: new Date(),
      updatedAt: new Date(),
    }
  })

  const [expandedAspect, setExpandedAspect] = useState<string | null>(null)
  const [editingDetailId, setEditingDetailId] = useState<{ aspectId: string; index: number; parentAspectId?: string } | null>(null)
  const [editingDetailValue, setEditingDetailValue] = useState('')
  const [editingSectionId, setEditingSectionId] = useState<{ aspectId: string; detailIndex: number; sectionId: string; parentAspectId?: string } | null>(null)
  const [editingSectionValue, setEditingSectionValue] = useState('')
  const [editingSectionTitle, setEditingSectionTitle] = useState('')
  const [isExporting, setIsExporting] = useState(false)
  const [lastSavedTime, setLastSavedTime] = useState<Date | null>(null)
  const [isCodeEditorOpen, setIsCodeEditorOpen] = useState(false)
  const [isDisclaimerOpen, setIsDisclaimerOpen] = useState(false)
  const [pageSize, setPageSize] = useState<PageSize>(() => {
    const saved = localStorage.getItem(PAGE_SIZE_KEY)
    return saved === 'A3' ? 'A3' : 'A4'
  })
  const [pageOrientation, setPageOrientation] = useState<PageOrientation>(() => {
    const saved = localStorage.getItem(PAGE_ORIENTATION_KEY)
    return saved === 'portrait' ? 'portrait' : 'landscape'
  })
  const mindmapRef = useRef<any>(null)

  useEffect(() => {
    localStorage.setItem(PAGE_SIZE_KEY, pageSize)
  }, [pageSize])

  useEffect(() => {
    localStorage.setItem(PAGE_ORIENTATION_KEY, pageOrientation)
  }, [pageOrientation])

  // Add template to the current plan
  const handleAddTemplate = () => {
    setPlan({
      id: plan.id,
      familyMember: plan.familyMember,
      aspects: DEFAULT_ASPECTS,
      createdAt: plan.createdAt,
      updatedAt: new Date(),
    })
  }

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

  const handleDetailClick = (aspectId: string, detailIndex: number, detail: Detail, parentAspectId?: string) => {
    setEditingDetailId({ aspectId, index: detailIndex, parentAspectId })
    setEditingDetailValue(detail.content)
  }

  const handleSectionClick = (aspectId: string, detailIndex: number, section: any, parentAspectId?: string) => {
    setEditingSectionId({ aspectId, detailIndex, sectionId: section.id, parentAspectId })
    setEditingSectionValue(section.content)
    setEditingSectionTitle(section.title)
  }

  const handleSectionSave = () => {
    if (!editingSectionId) return
    const newPlan = { ...plan }
    
    let aspect: LifeAspect | undefined
    const detailObj = editingSectionId
    
    if (detailObj.parentAspectId) {
      // This is a sub-aspect
      const parentAspect = newPlan.aspects.find(a => a.id === detailObj.parentAspectId)
      if (!parentAspect || !parentAspect.subAspects) return
      aspect = parentAspect.subAspects.find(sa => sa.id === detailObj.aspectId)
    } else {
      // This is a main aspect
      aspect = newPlan.aspects.find(a => a.id === detailObj.aspectId)
    }
    
    if (!aspect) return
    const detail = aspect.details[detailObj.detailIndex]
    if (!detail || !detail.sections) return
    const section = detail.sections.find(s => s.id === detailObj.sectionId)
    if (!section) return
    section.content = editingSectionValue
    section.title = editingSectionTitle
    setPlan(newPlan)
    setEditingSectionId(null)
    setEditingSectionValue('')
    setEditingSectionTitle('')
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
        aspects: [],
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
        onShowDisclaimer={() => setIsDisclaimerOpen(true)}
        onAddTemplate={handleAddTemplate}
        isExporting={isExporting}
        lastSavedTime={lastSavedTime}
        pageSize={pageSize}
        onPageSizeChange={setPageSize}
        pageOrientation={pageOrientation}
        onPageOrientationChange={setPageOrientation}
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
            onSectionClick={handleSectionClick}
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
              pageSize={pageSize}
              pageOrientation={pageOrientation}
            />
          </Box>

          {/* Section Editor Panel */}
          {editingSectionId && (
            <Box 
              w="400px" 
              bg="gray.50" 
              borderLeft="1px solid" 
              borderColor="gray.200"
              p={4}
              overflowY="auto"
              display="flex"
              flexDir="column"
              gap={4}
            >
              <div>
                <Text fontWeight="bold" mb={1}>Sectie bewerken</Text>
                <Text fontSize="sm" color="gray.600" mb={3}>
                  {(() => {
                    let aspect: LifeAspect | undefined
                    if (editingSectionId.parentAspectId) {
                      const parentAspect = plan.aspects.find(a => a.id === editingSectionId.parentAspectId)
                      if (parentAspect && parentAspect.subAspects) {
                        aspect = parentAspect.subAspects.find(sa => sa.id === editingSectionId.aspectId)
                      }
                    } else {
                      aspect = plan.aspects.find(a => a.id === editingSectionId.aspectId)
                    }
                    return aspect?.details[editingSectionId.detailIndex]?.content.replace(/<[^>]*>/g, '').substring(0, 40) + '...' || 'Detail'
                  })()}
                </Text>
                {editingSectionId && (
                  <VStack gap={3} align="stretch">
                    <div>
                      <label style={{ display: 'block', fontSize: '12px', fontWeight: 'bold', marginBottom: '4px' }}>Sectie naam</label>
                      <input
                        type="text"
                        value={editingSectionTitle}
                        onChange={(e) => setEditingSectionTitle(e.target.value)}
                        style={{
                          width: '100%',
                          padding: '8px',
                          border: '1px solid #cbd5e0',
                          borderRadius: '4px',
                          fontFamily: 'inherit',
                          fontSize: '14px',
                          boxSizing: 'border-box'
                        }}
                        placeholder="Voer sectie naam in..."
                      />
                    </div>
                    <WysiwygEditor
                      value={editingSectionValue}
                      onChange={setEditingSectionValue}
                      onSave={handleSectionSave}
                      onCancel={() => {
                        setEditingSectionId(null)
                        setEditingSectionValue('')
                        setEditingSectionTitle('')
                      }}
                    />
                  </VStack>
                )}
              </div>
            </Box>
          )}
        </HStack>
        <Disclaimer isOpen={isDisclaimerOpen} onClose={() => setIsDisclaimerOpen(false)} />
    </Box>
  )
}

export default App
