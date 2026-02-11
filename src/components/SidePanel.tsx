import React, { useState } from 'react';
import {
  Box,
  VStack,
  HStack,
  Text,
  Heading,
  Input,
  Button,
  IconButton,
} from '@chakra-ui/react';
import { FiCamera } from 'react-icons/fi';
import type { FamilyPlan, LifeAspect, Detail } from '../types';

interface SidePanelProps {
  plan: FamilyPlan;
  onUpdate: (plan: FamilyPlan) => void;
  onAspectClick?: (aspectId: string) => void;
  expandedAspect: string | null;
  onExpandedAspectChange: (aspectId: string | null) => void;
  onDetailClick?: (aspectId: string, detailIndex: number, detail: Detail, parentAspectId?: string) => void;
  onSectionClick?: (aspectId: string, detailIndex: number, section: any, parentAspectId?: string) => void;
}

export const SidePanel: React.FC<SidePanelProps> = ({ 
  plan, 
  onUpdate, 
  onAspectClick,
  expandedAspect,
  onExpandedAspectChange,
  onDetailClick,
  onSectionClick
}) => {
  const [editingMemberName, setEditingMemberName] = useState(false);
  const [memberName, setMemberName] = useState(plan.familyMember.name);
  const [expandedAspectIds, setExpandedAspectIds] = useState<Set<string>>(new Set());
  const [draggedAspectId, setDraggedAspectId] = useState<string | null>(null);

  const toggleAspectExpand = (aspectId: string) => {
    const newSet = new Set(expandedAspectIds);
    if (newSet.has(aspectId)) {
      newSet.delete(aspectId);
    } else {
      newSet.add(aspectId);
    }
    setExpandedAspectIds(newSet);
  };

  const handleDeleteAspect = (aspectId: string) => {
    const aspect = plan.aspects.find(a => a.id === aspectId);
    if (!aspect) return;
    
    if (!window.confirm(`Wil je het facet "${aspect.title}" verwijderen?`)) {
      return;
    }
    
    const updatedPlan = { ...plan };
    updatedPlan.aspects = updatedPlan.aspects.filter((a) => a.id !== aspectId);
    updatedPlan.updatedAt = new Date();
    onUpdate(updatedPlan);
  };

  const handleUpdateMemberName = () => {
    if (memberName.trim()) {
      const updatedPlan = { ...plan };
      updatedPlan.familyMember.name = memberName;
      updatedPlan.updatedAt = new Date();
      onUpdate(updatedPlan);
      setEditingMemberName(false);
    }
  };

  const handleAddAspect = () => {
    const colors = ['#FF6B6B', '#4ECDC4', '#45B7D1', '#FFA07A', '#98D8C8', '#F7DC6F', '#BB8FCE', '#85C1E2'];
    const newAspect: LifeAspect = {
      id: Date.now().toString(),
      title: 'Nieuw facet',
      color: colors[plan.aspects.length % colors.length],
      details: [
        { id: 'detail-1', content: 'Detail 1' },
        { id: 'detail-2', content: 'Detail 2' }
      ],
    };
    const updatedPlan = { ...plan };
    updatedPlan.aspects.push(newAspect);
    updatedPlan.updatedAt = new Date();
    onUpdate(updatedPlan);
  };

  const handleAddSubAspect = (parentAspectId: string) => {
    const colors = ['#FF6B6B', '#4ECDC4', '#45B7D1', '#FFA07A', '#98D8C8', '#F7DC6F', '#BB8FCE', '#85C1E2'];
    const newSubAspect: LifeAspect = {
      id: Date.now().toString(),
      title: 'Nieuw sub-facet',
      color: colors[Math.floor(Math.random() * colors.length)],
      details: [
        { id: 'detail-1', content: 'Detail 1' },
        { id: 'detail-2', content: 'Detail 2' }
      ],
    };
    const updatedPlan = { ...plan };
    const parentAspect = updatedPlan.aspects.find(a => a.id === parentAspectId);
    if (parentAspect) {
      if (!parentAspect.subAspects) {
        parentAspect.subAspects = [];
      }
      parentAspect.subAspects.push(newSubAspect);
      updatedPlan.updatedAt = new Date();
      onUpdate(updatedPlan);
    }
  };

  const handleAddSection = (aspectId: string, detailIndex: number, parentAspectId?: string) => {
    const updatedPlan = { ...plan };
    let aspect: LifeAspect | undefined;
    
    if (parentAspectId) {
      // This is a sub-aspect
      const parentAspect = updatedPlan.aspects.find(a => a.id === parentAspectId);
      if (!parentAspect || !parentAspect.subAspects) return;
      aspect = parentAspect.subAspects.find(sa => sa.id === aspectId);
    } else {
      // This is a main aspect
      aspect = updatedPlan.aspects.find(a => a.id === aspectId);
    }
    
    if (!aspect) return;
    
    const detail = aspect.details[detailIndex];
    if (!detail) return;
    
    if (!detail.sections) {
      detail.sections = [];
    }
    
    const newSection = {
      id: `section-${Date.now()}`,
      title: 'Nieuwe sectie',
      content: 'Inhoud',
    };
    
    detail.sections.push(newSection);
    updatedPlan.updatedAt = new Date();
    onUpdate(updatedPlan);
  };

  const handleSelectAspect = (aspect: LifeAspect) => {
    onExpandedAspectChange(aspect.id);
    onAspectClick?.(aspect.id);
  };

  const handleDragStart = (e: React.DragEvent, aspectId: string) => {
    setDraggedAspectId(aspectId);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
  };

  const handleDrop = (e: React.DragEvent, targetAspectId: string) => {
    e.preventDefault();
    if (!draggedAspectId || draggedAspectId === targetAspectId) return;

    const updatedPlan = { ...plan };
    const draggedIndex = updatedPlan.aspects.findIndex(a => a.id === draggedAspectId);
    const targetIndex = updatedPlan.aspects.findIndex(a => a.id === targetAspectId);

    if (draggedIndex !== -1 && targetIndex !== -1) {
      const [draggedAspect] = updatedPlan.aspects.splice(draggedIndex, 1);
      updatedPlan.aspects.splice(targetIndex, 0, draggedAspect);
      updatedPlan.updatedAt = new Date();
      onUpdate(updatedPlan);
    }
    setDraggedAspectId(null);
  };

  const handleDragEnd = () => {
    setDraggedAspectId(null);
  };

  return (
    <Box
      width="280px"
      height="100vh"
      bg="gray.50"
      borderRight="1px solid"
      borderColor="gray.300"
      padding="3"
      flexShrink={0}
      display="flex"
      flexDirection="column"
      overflow="hidden"
    >
      {/* Member Header */}
      <VStack gap="2" align="stretch" mb="4">
        <Heading size="sm" color="gray.700">
          Jongere
        </Heading>
        {editingMemberName ? (
          <HStack gap="2">
            <Input
              value={memberName}
              onChange={(e) => setMemberName(e.target.value)}
              size="sm"
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleUpdateMemberName();
              }}
            />
            <Button colorScheme="blue" size="sm" onClick={handleUpdateMemberName}>
              ✓
            </Button>
          </HStack>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            width="100%"
            justifyContent="flex-start"
            colorScheme="gray"
            onClick={() => setEditingMemberName(true)}
          >
            {plan.familyMember.name}
          </Button>
        )}
        <Button
          size="sm"
          variant="outline"
          width="100%"
          colorScheme="blue"
          onClick={() => {
            const input = document.createElement('input')
            input.type = 'file'
            input.accept = 'image/*'
            input.onchange = (e: any) => {
              const file = e.target.files[0]
              if (!file) return
              const reader = new FileReader()
              reader.onload = (event: any) => {
                const updatedPlan = { ...plan }
                updatedPlan.familyMember.photo = event.target.result
                updatedPlan.updatedAt = new Date()
                onUpdate(updatedPlan)
              }
              reader.readAsDataURL(file)
            }
            input.click()
          }}
        >
          <FiCamera /> {plan.familyMember.photo ? 'Foto wijzigen' : 'Foto toevoegen'}
        </Button>
      </VStack>

      {/* Tree Structure */}
      <Box flex="1" overflowY="auto" mb="2" pr="2">
        <HStack justify="space-between" align="center" mb="2">
          <Heading size="sm" color="gray.700">
            Levensfacetten
          </Heading>
          <Button
            onClick={handleAddAspect}
            size="xs"
            colorScheme="blue"
            variant="solid"
          >
            +
          </Button>
        </HStack>
        <VStack gap="0" align="stretch">
          {plan.aspects.map((aspect) => (
            <Box key={aspect.id}>
              {/* Aspect Row */}
              <HStack
                p="2"
                bg={expandedAspect === aspect.id ? 'blue.50' : 'white'}
                borderRadius="sm"
                cursor="pointer"
                _hover={{ bg: 'gray.100' }}
                gap="1"
                draggable
                onDragStart={(e) => handleDragStart(e, aspect.id)}
                onDragOver={handleDragOver}
                onDrop={(e) => handleDrop(e, aspect.id)}
                onDragEnd={handleDragEnd}
                opacity={draggedAspectId === aspect.id ? 0.5 : 1}
                transition="all 0.2s"
              >
                {/* Expand/Collapse Button */}
                <Button
                  size="xs"
                  variant="ghost"
                  padding="0"
                  minWidth="20px"
                  width="20px"
                  height="20px"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleAspectExpand(aspect.id);
                  }}
                  fontSize="12px"
                  color="gray.600"
                >
                  {expandedAspectIds.has(aspect.id) ? '▼' : '▶'}
                </Button>

                {/* Aspect Content */}
                <VStack
                  align="start"
                  gap="0.5"
                  flex="1"
                  onClick={() => handleSelectAspect(aspect)}
                >
                  <HStack gap="2" width="100%">
                    <Box
                      width="3"
                      height="3"
                      borderRadius="full"
                      bg={aspect.color}
                      flexShrink={0}
                    />
                    <Text fontWeight="600" fontSize="sm" color="gray.800" flex="1">
                      {aspect.title}
                    </Text>
                  </HStack>
                </VStack>

                {/* Delete Button */}
                <IconButton
                  aria-label="Delete aspect"
                  size="xs"
                  variant="ghost"
                  colorScheme="red"
                  height="20px"
                  width="20px"
                  minWidth="20px"
                  onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
                    e.stopPropagation();
                    handleDeleteAspect(aspect.id);
                  }}
                  _hover={{ bg: 'red.100' }}
                >
                  ✕
                </IconButton>
              </HStack>

              {/* Details List - Shown when Expanded */}
              {expandedAspectIds.has(aspect.id) && (
                <Box maxH="200px" overflowY="auto" bg="gray.50">
                  <VStack gap="0" align="stretch" pl="6" py="1">
                  {aspect.details.map((detail: Detail, index: number) => (
                    <Box key={`${aspect.id}-detail-${index}`}>
                      <HStack
                        p="1.5"
                        bg="white"
                        borderRadius="sm"
                        cursor="pointer"
                        _hover={{ bg: 'gray.50' }}
                        gap="1"
                        fontSize="xs"
                        color="gray.700"
                        onClick={() => {
                          onExpandedAspectChange(aspect.id);
                          onDetailClick?.(aspect.id, index, detail);
                        }}
                      >
                        <Box width="4" height="4" flexShrink={0}>
                          📄
                        </Box>
                        <Text
                          flex="1"
                          whiteSpace="nowrap"
                          overflow="hidden"
                          textOverflow="ellipsis"
                          maxWidth="150px"
                        >
                          {detail.content.replace(/<[^>]*>/g, '').substring(0, 30)}
                        </Text>
                      </HStack>
                      
                      {/* Sections displayed horizontally */}
                      {detail.sections && detail.sections.length > 0 && (
                        <HStack
                          pl="2"
                          py="1"
                          gap="1"
                          overflowX="auto"
                          fontSize="xs"
                        >
                          {detail.sections.map((section) => (
                            <Box
                              key={section.id}
                              bg="blue.50"
                              border="1px solid"
                              borderColor="blue.200"
                              borderRadius="sm"
                              px="2"
                              py="1"
                              flexShrink={0}
                              cursor="pointer"
                              _hover={{ bg: 'blue.100' }}
                              title={section.content.replace(/<[^>]*>/g, '')}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (onSectionClick) {
                                  onSectionClick(aspect.id, index, section);
                                }
                              }}
                            >
                              <Text fontWeight="500" color="blue.700" whiteSpace="nowrap">
                                {section.title}
                              </Text>
                            </Box>
                          ))}
                          <Button
                            size="xs"
                            variant="ghost"
                            colorScheme="blue"
                            height="auto"
                            minHeight="22px"
                            padding="0 4px"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleAddSection(aspect.id, index);
                            }}
                            title="Sectie toevoegen"
                          >
                            +
                          </Button>
                        </HStack>
                      )}
                      
                      {/* Button to add first section if none exist */}
                      {(!detail.sections || detail.sections.length === 0) && (
                        <HStack pl="2" py="1" gap="1">
                          <Button
                            size="xs"
                            variant="ghost"
                            colorScheme="blue"
                            fontSize="xs"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleAddSection(aspect.id, index);
                            }}
                            title="Eerste sectie toevoegen"
                          >
                            + Sectie
                          </Button>
                        </HStack>
                      )}
                    </Box>
                  ))}
                  </VStack>

                  {/* Sub-Aspects Section */}
                  {aspect.subAspects && aspect.subAspects.length > 0 && (
                    <VStack gap="1" align="stretch" pl="2" py="2" borderTop="1px solid" borderColor="gray.200">
                      <Text fontSize="xs" fontWeight="bold" color="gray.600" px="2">
                        Sub-facetten
                      </Text>
                      {aspect.subAspects.map((subAspect) => (
                        <Box key={subAspect.id} bg="orange.50" borderRadius="sm" overflow="hidden">
                          <HStack
                            p="1.5"
                            cursor="pointer"
                            _hover={{ bg: 'orange.100' }}
                            gap="1"
                            fontSize="xs"
                            color="gray.700"
                            onClick={() => {
                              onExpandedAspectChange(subAspect.id);
                              toggleAspectExpand(subAspect.id);
                            }}
                          >
                            <Box
                              width="2"
                              height="2"
                              borderRadius="full"
                              bg={subAspect.color}
                              flexShrink={0}
                            />
                            <Text flex="1" fontWeight="500">
                              {subAspect.title}
                            </Text>
                            <Text fontSize="10px" color="gray.500">
                              {expandedAspectIds.has(subAspect.id) ? '▼' : '▶'}
                            </Text>
                          </HStack>

                          {/* Sub-Aspect Details */}
                          {expandedAspectIds.has(subAspect.id) && (
                            <VStack gap="0" align="stretch" bg="orange.50" py="1">
                              {subAspect.details.map((detail: Detail, index: number) => (
                                <Box key={`${subAspect.id}-detail-${index}`}>
                                  <HStack
                                    p="1.5"
                                    bg="white"
                                    borderRadius="sm"
                                    cursor="pointer"
                                    _hover={{ bg: 'gray.50' }}
                                    gap="1"
                                    fontSize="xs"
                                    color="gray.700"
                                    mx="1"
                                    onClick={() => {
                                      onExpandedAspectChange(subAspect.id);
                                      onDetailClick?.(subAspect.id, index, detail, aspect.id);
                                    }}
                                  >
                                    <Box width="4" height="4" flexShrink={0}>
                                      📄
                                    </Box>
                                    <Text
                                      flex="1"
                                      whiteSpace="nowrap"
                                      overflow="hidden"
                                      textOverflow="ellipsis"
                                      maxWidth="150px"
                                    >
                                      {detail.content.replace(/<[^>]*>/g, '').substring(0, 30)}
                                    </Text>
                                  </HStack>

                                  {/* Sub-Aspect Sections */}
                                  {detail.sections && detail.sections.length > 0 && (
                                    <HStack
                                      pl="2"
                                      py="1"
                                      gap="1"
                                      overflowX="auto"
                                      fontSize="xs"
                                    >
                                      {detail.sections.map((section) => (
                                        <Box
                                          key={section.id}
                                          bg="blue.50"
                                          border="1px solid"
                                          borderColor="blue.200"
                                          borderRadius="sm"
                                          px="2"
                                          py="1"
                                          flexShrink={0}
                                          cursor="pointer"
                                          _hover={{ bg: 'blue.100' }}
                                          title={section.content.replace(/<[^>]*>/g, '')}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            if (onSectionClick) {
                                              onSectionClick(subAspect.id, index, section, aspect.id);
                                            }
                                          }}
                                        >
                                          <Text fontWeight="500" color="blue.700" whiteSpace="nowrap">
                                            {section.title}
                                          </Text>
                                        </Box>
                                      ))}
                                      <Button
                                        size="xs"
                                        variant="ghost"
                                        colorScheme="blue"
                                        height="auto"
                                        minHeight="22px"
                                        padding="0 4px"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleAddSection(subAspect.id, index, aspect.id);
                                        }}
                                        title="Sectie toevoegen"
                                      >
                                        +
                                      </Button>
                                    </HStack>
                                  )}

                                  {/* Button to add first section if none exist */}
                                  {(!detail.sections || detail.sections.length === 0) && (
                                    <HStack pl="2" py="1" gap="1">
                                      <Button
                                        size="xs"
                                        variant="ghost"
                                        colorScheme="blue"
                                        fontSize="xs"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleAddSection(subAspect.id, index, aspect.id);
                                        }}
                                        title="Eerste sectie toevoegen"
                                      >
                                        + Sectie
                                      </Button>
                                    </HStack>
                                  )}
                                </Box>
                              ))}
                            </VStack>
                          )}
                        </Box>
                      ))}
                    </VStack>
                  )}
                  
                  {/* Add Sub-Aspect Button */}
                  <Box p="1">
                    <Button
                      size="xs"
                      variant="ghost"
                      colorScheme="orange"
                      fontSize="xs"
                      width="100%"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleAddSubAspect(aspect.id);
                      }}
                    >
                      + Sub-facet
                    </Button>
                  </Box>
                </Box>
              )}
            </Box>
          ))}
        </VStack>
      </Box>
    </Box>
  );
};
