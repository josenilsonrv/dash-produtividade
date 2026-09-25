// 🎨 [INÍCIO: COMPONENTE - AVATAR]
import React, { useState } from 'react';

// 🎨 [INÍCIO: COMPONENTE - AVATAR - AVATAR PROPS]
export interface AvatarProps {
  /** URL da foto (o Google manda em `user_metadata.avatar_url`). */
  src?: string | null;
  /** Nome usado no texto alternativo da imagem. */
  name?: string | null;
  /** Conteúdo exibido quando não há foto (ou quando ela falha ao carregar). */
  fallback: React.ReactNode;
  /** Classes do elemento (tamanho, arredondamento, cor de fundo/texto). */
  className?: string;
  /** `title` do `<img>` (normalmente o e-mail). */
  title?: string;
}

/**
 * Foto do perfil com queda para as iniciais.
 *
 * A foto era **lida** da sessão (`AuthContext.toAuthUser`) e **nunca renderizada** — por isso
 * a imagem do Google não aparecia em lugar nenhum. O `onError` cobre URL expirada, e o
 * `key` faz o estado de falha reiniciar quando a URL muda.
 *
 * `block aspect-square object-cover`: a imagem tem de preencher um quadrado exato. Sem o
 * `aspect-square`/`object-cover` ela podia esticar ou transbordar o círculo (o "a foto não
 * aparece direito" no celular); quem chama passa o tamanho (`w-9 h-9`) e o `rounded-full`.
 */
// 🎨 [FIM: COMPONENTE - AVATAR - AVATAR PROPS]
// 🎨 [INÍCIO: COMPONENTE - AVATAR - AVATAR]
export const Avatar: React.FC<AvatarProps> = ({ src, name, fallback, className = '', title }) => {
  const [falhou, setFalhou] = useState(false);
  const foto = src && !falhou ? src : null;

  if (!foto) {
    return <span className={className}>{fallback}</span>;
  }

  return (
    <img
      key={foto}
      src={foto}
      alt={name ? `Foto de ${name}` : 'Foto do perfil'}
      title={title}
      referrerPolicy="no-referrer"
      onError={() => setFalhou(true)}
      className={`${className} block aspect-square object-cover`}
    />
  );
};
// 🎨 [FIM: COMPONENTE - AVATAR - AVATAR]
// 🎨 [FIM: COMPONENTE - AVATAR]
