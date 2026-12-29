import type { house as source } from '../en/house.ts'
import type { Translated } from '../translated.ts'

export const house: Translated<typeof source> = {
  welcome:
    'Bienvenue dans Wica ! On va tout préparer pour que tu en profites au mieux. Pour commencer, il nous faut un fournisseur de modèles d’intelligence artificielle.',
  language:
    'Dans quelle langue veux-tu qu’on parle ? C’est seulement pour notre conversation : la langue des boutons et des menus de Wica se choisit dans ses réglages.',
}
