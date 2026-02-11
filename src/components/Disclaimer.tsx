import React from 'react';
import {
  VStack,
  Text,
  Heading,
  Button,
  Box,
} from '@chakra-ui/react';

interface DisclaimerProps {
  isOpen: boolean;
  onClose: () => void;
}

export const Disclaimer: React.FC<DisclaimerProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <Box
      position="fixed"
      top={0}
      left={0}
      right={0}
      bottom={0}
      bg="blackAlpha.600"
      display="flex"
      alignItems="center"
      justifyContent="center"
      zIndex={1000}
      onClick={onClose}
    >
      <Box
        bg="white"
        borderRadius="lg"
        boxShadow="lg"
        p={8}
        maxW="600px"
        maxH="90vh"
        overflowY="auto"
        onClick={(e) => e.stopPropagation()}
      >
        <Heading size="lg" mb={6}>
          Gezinsplan - Over Dit Project
        </Heading>

        <VStack align="start" gap={4} fontSize="sm">
          <Box>
            <Heading size="md" mb={2}>
              Wat is Gezinsplan?
            </Heading>
            <Text>
              Gezinsplan is een hobbyproject van <strong>Tim Van Onckelen</strong>, gericht op het helpen van hulpverleners om gezinsplannen visueel en snel te creëren.
            </Text>
          </Box>

          <Box>
            <Heading size="md" mb={2}>
              Geen Support
            </Heading>
            <Text>
              Dit is een hobbyproject. Er is geen formele ondersteuning beschikbaar. Gebruik het op eigen risico.
            </Text>
          </Box>

          <Box>
            <Heading size="md" mb={2}>
              Doelgroep
            </Heading>
            <Text>
              Dit gereedschap is speciaal ontworpen voor hulpverleners (maatschappelijk werkers, jeugdcoaches, gezinscoaches) die snel en visueel aantrekkelijke gezinsplannen willen creëren.
            </Text>
          </Box>

          <Box>
            <Heading size="md" mb={2}>
              Functies
            </Heading>
            <VStack align="start" pl={4} gap={1}>
              <Text>• Mindmap visualisatie van gezinsstructuur</Text>
              <Text>• Secties voor gedetailleerde informatie</Text>
              <Text>• Code editor voor snelle invoer (DSL)</Text>
              <Text>• Export als SVG en PNG</Text>
              <Text>• Lokale opslag (geen gegevens online)</Text>
            </VStack>
          </Box>

          <Box>
            <Heading size="md" mb={2}>
              Privacy
            </Heading>
            <Text>
              Alle gegevens worden lokaal in je browser opgeslagen. Er worden geen gegevens naar servers verzonden of opgeslagen.
            </Text>
          </Box>

          <Box>
            <Heading size="md" mb={2}>
              Licentie
            </Heading>
            <Text>
              Dit project is gratis beschikbaar. Het gebruik ervan is geheel op eigen risico van de gebruiker.
            </Text>
          </Box>
        </VStack>

        <Button onClick={onClose} mt={6} colorScheme="blue" w="100%">
          Sluiten
        </Button>
      </Box>
    </Box>
  );
};
