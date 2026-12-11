import {useEffect,useRef,useState,type ChangeEventHandler} from 'react';
import CommunityIcon from './layout/CommunityIcon';
import {useLanguage} from '../contexts/LanguageContext';
import '../styles/avatarMenu.css';
export default function AvatarMenu({src,name,disabled=false,className='',onFileChange}:{src?:string;name:string;disabled?:boolean;className?:string;onFileChange:ChangeEventHandler<HTMLInputElement>}) {
 const {ui}=useLanguage();
  const [avatarMenuOpen, setAvatarMenuOpen] = useState(false);
  const [avatarViewerOpen, setAvatarViewerOpen] = useState(false);
  const avatarArea = useRef<HTMLDivElement>(null);
  const avatarButton = useRef<HTMLButtonElement>(null);
  const avatarInput = useRef<HTMLInputElement>(null);
  const avatarDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!avatarMenuOpen) return;
    const outside = (event: PointerEvent) => {
      if (!avatarArea.current?.contains(event.target as Node)) setAvatarMenuOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setAvatarMenuOpen(false); avatarButton.current?.focus(); }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [avatarMenuOpen]);
  useEffect(() => {
    if (!avatarViewerOpen || !avatarDialog.current) return;
    const dialog = avatarDialog.current;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = 'hidden';
    return () => { dialog.close(); document.body.style.overflow = previousOverflow; avatarButton.current?.focus(); };
  }, [avatarViewerOpen]);

 return <>            <div className={`profile-avatar-control ${className}`} ref={avatarArea}>
              <button type="button" ref={avatarButton} className="edit-profile-avatar" aria-label={ui("Ảnh đại diện")} aria-expanded={avatarMenuOpen} aria-controls="profile-avatar-options" disabled={disabled} aria-busy={disabled} onClick={()=>setAvatarMenuOpen(v=>!v)}>
                {src ? <img src={src} alt={ui("Ảnh đại diện")} className="edit-profile-avatar-image" /> : <span>{name.trim().charAt(0).toUpperCase() || "U"}</span>}
              </button>
              {avatarMenuOpen && <div id="profile-avatar-options" className="edit-profile-avatar-menu">
                <button type="button" disabled={!src} onClick={()=>{setAvatarMenuOpen(false);setAvatarViewerOpen(true);}}><CommunityIcon name="image"/>{ui("Xem ảnh đại diện")}</button>
                <button type="button" onClick={()=>{setAvatarMenuOpen(false);avatarInput.current?.click();}}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6h4l2-3h4l2 3h4a1 1 0 0 1 1 1v13H3V7a1 1 0 0 1 1-1Z"/><circle cx="12" cy="13" r="4"/></svg>{ui("Thay ảnh đại diện")}</button>
              </div>}
              <input ref={avatarInput} type="file" accept="image/*" disabled={disabled} onChange={onFileChange} className="edit-profile-hidden-input" aria-label={ui("Thay ảnh đại diện")}/>
            </div>
          {avatarViewerOpen && <dialog ref={avatarDialog} className="edit-profile-avatar-viewer" aria-label={ui("Xem ảnh đại diện")} onCancel={()=>setAvatarViewerOpen(false)} onClick={event=>{if(event.target===event.currentTarget)setAvatarViewerOpen(false);}}>
            <button type="button" className="edit-profile-viewer-close" aria-label={ui("Đóng")} onClick={()=>setAvatarViewerOpen(false)} autoFocus><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>
            <img src={src} alt={ui("Ảnh đại diện")} />
          </dialog>}</>;
}
