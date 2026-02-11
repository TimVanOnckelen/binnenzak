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
  onDetailClick?: (aspectId: string, detailIndex: number, detail: Detail) => void;
}

export const SidePanel: React.FC<SidePanelProps> = ({ 
  plan, 
  onUpdate, 
  onAspectClick,
  expandedAspect,
  onExpandedAspectChange,
  onDetailClick 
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
      overflowY="auto"
      flexShrink={0}
      display="flex"
      flexDirection="column"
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
      <Box flex="1" overflowY="auto" mb="3">
        <Heading size="sm" color="gray.700" mb="2">
          Levensfacetten
        </Heading>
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
                            >
                              <Text fontWeight="500" color="blue.700" whiteSpace="nowrap">
                                {section.title}
                              </Text>
                            </Box>
                          ))}
                        </HStack>
                      )}
                    </Box>
                  ))}
                  </VStack>
                </Box>
              )}
            </Box>
          ))}
        </VStack>
      </Box>

      {/* Add Aspect Button */}
      <Button
        onClick={handleAddAspect}
        width="100%"
        size="sm"
        colorScheme="blue"
        variant="solid"
      >
        + Facet toevoegen
      </Button>
    </Box>
  );
};
